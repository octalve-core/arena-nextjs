import type { Pool } from "pg";
import { walletRepositoryPg } from "./wallet.pg";

/**
 * A purchase as ONE database transaction: debit the wallet, write the transaction, the wallet history and the
 * commission, or none of it. Compare src/server/services/purchase.service.ts, where each step is its own call and a
 * failure after the debit has to undo the earlier steps by hand (`rollBack`): that code is the part of the money
 * flow that is hardest to test and easiest to get wrong (ISS-0029 point 2 was exactly such a rollback bug).
 */
export class Insufficient extends Error {}

export async function purchase(
	pool: Pool,
	spec: {
		userId: string;
		amount: number;
		commissionPercent: number;
		/** a test hook: throw at this step (1 after the debit, 2 after the transaction, 3 after the history) */
		failAfter?: 1 | 2 | 3;
	}
) {
	const client = await pool.connect();
	try {
		await client.query("begin");
		const wallets = walletRepositoryPg(client);
		const debited = await wallets.debit(spec.userId, "live", spec.amount);
		if (!debited) throw new Insufficient("Insuffient wallet fund");
		if (spec.failAfter === 1)
			throw new Error("injected failure after the debit");

		const tx = (
			await client.query(
				"insert into transactions (user_id, item_id, amount, charged, properties) values ($1, $2, $3, true, $4) returning *",
				[
					spec.userId,
					`TN|A|${Date.now()}`,
					spec.amount,
					{ resData: { code: 200 } },
				]
			)
		).rows[0];
		if (spec.failAfter === 2)
			throw new Error("injected failure after the transaction");

		const balance = Number(debited.available);
		await client.query(
			"insert into wallet_history (transaction_id, user_id, amount, prev_balance, balance) values ($1, $2, $3, $4, $5)",
			[tx.id, spec.userId, spec.amount, balance + spec.amount, balance]
		);
		if (spec.failAfter === 3)
			throw new Error("injected failure after the history");

		await wallets.add(
			spec.userId,
			"live",
			"commission",
			(spec.commissionPercent / 100) * spec.amount
		);
		await client.query("commit");
		return tx;
	} catch (error) {
		await client.query("rollback");
		throw error;
	} finally {
		client.release();
	}
}

/**
 * Claims a pending transaction (the provider's code 400) and returns it as it was, or null when somebody else
 * claimed it first: the same contract as `transactionRepository.changeIf`. One statement; the second of two
 * concurrent claims waits for the row lock, re-checks the WHERE and finds it no longer pending.
 */
export async function claimPending(pool: Pool, id: string) {
	const { rows } = await pool.query(
		`with old as (select * from transactions where id = $1 and (properties->'resData'->>'code')::int = 400 for update)
		 update transactions t set status = true, charged = true, code = 200,
			properties = jsonb_set(t.properties, '{resData,code}', '200')
		 from old where t.id = old.id
		 returning old.*`,
		[id]
	);
	return rows[0] ?? null;
}
