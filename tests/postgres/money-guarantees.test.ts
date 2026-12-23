// The money guarantees of ADR 0014 on the REAL schema (prisma/schema.prisma), through Prisma, against PostgreSQL 18:
// the spike's checks (docs/spikes/postgres-wallet.md) moved onto the tables the application will use. They are the
// contract the stage 3 repositories must pass: a repository that moves a balance, claims a pending transaction or
// records a funding must do it the way these tests do, and these tests must pass unchanged on what it writes.
//
// How money is written in raw SQL on this schema, and why (the rules every test below follows):
//   - Amounts are BOUND as `Prisma.Decimal` (or a string) and cast `::numeric` in the statement, never interpolated and
//     never passed as a JavaScript double: 0.1 + 0.2 is not 0.3 in a double.
//   - One statement that both checks and changes (`UPDATE ... WHERE available >= $n RETURNING`) is atomic by itself:
//     PostgreSQL locks the row, and a second writer re-checks the WHERE after the first commits.
//   - A read that decides a write takes the row lock first (`SELECT ... FOR UPDATE`) inside `$transaction`, which pins one
//     connection for its whole length (so the lock is safe behind Neon's pooler, which works in transaction mode).
//   - Several writes that must stand or fall together are ONE `$transaction`: an error anywhere rolls all of it back.
import { beforeEach, describe, expect, it } from "vitest";
import {
	Prisma,
	db,
	insertUser,
	insertWallet,
	newId,
	resetDatabase,
} from "../support/postgres";
import { ObjectId } from "../support/object-id";

const money = (value: number | string) => new Prisma.Decimal(value);

type Executor = Pick<typeof db, "$queryRaw" | "$executeRaw">;

/** Takes `amount` from the live spendable balance only if it is there. Returns the balance after, or null. */
async function take(
	exec: Executor,
	userId: string,
	amount: number | string
): Promise<Prisma.Decimal | null> {
	const rows = await exec.$queryRaw<{ available: Prisma.Decimal }[]>`
		UPDATE wallets
		SET available = available - ${money(amount)}::numeric, updated_at = now()
		WHERE user_id = ${userId} AND available >= ${money(amount)}::numeric
		RETURNING available`;
	return rows[0]?.available ?? null;
}

/** Adds `amount` (negative removes, unguarded: the agent may record a purchase that already happened). */
async function add(
	exec: Executor,
	userId: string,
	amount: number | string
): Promise<Prisma.Decimal | null> {
	const rows = await exec.$queryRaw<{ available: Prisma.Decimal }[]>`
		UPDATE wallets
		SET available = available + ${money(amount)}::numeric, updated_at = now()
		WHERE user_id = ${userId}
		RETURNING available`;
	return rows[0]?.available ?? null;
}

const balanceOf = async (userId: string) =>
	(await db.wallet.findUniqueOrThrow({ where: { userId } })).available;

beforeEach(resetDatabase);

describe("(a) a guarded debit never overdraws", () => {
	it("20 concurrent debits of 100 from 1,000: exactly 10 succeed and the balance ends at 0", async () => {
		const wallet = await insertWallet({ available: money(1000) });
		const results = await Promise.all(
			Array.from({ length: 20 }, () => take(db, wallet.userId!, 100))
		);
		const succeeded = results.filter(r => r !== null);
		expect(succeeded).toHaveLength(10);
		expect(results.filter(r => r === null)).toHaveLength(10);
		// every success saw a different balance: 900, 800, ... 0
		expect(succeeded.map(r => r!.toNumber()).sort((a, b) => b - a)).toEqual([
			900, 800, 700, 600, 500, 400, 300, 200, 100, 0,
		]);
		expect((await balanceOf(wallet.userId!)).toString()).toBe("0");
	});

	it("is refused at once when the balance is not enough, and leaves it alone", async () => {
		const wallet = await insertWallet({ available: money("99.99") });
		expect(await take(db, wallet.userId!, 100)).toBeNull();
		expect((await balanceOf(wallet.userId!)).toFixed(2)).toBe("99.99");
		expect(await take(db, wallet.userId!, "99.99")).not.toBeNull();
		expect((await balanceOf(wallet.userId!)).toFixed(2)).toBe("0.00");
	});

	it("holds with a row lock too: read the balance FOR UPDATE inside a transaction, then decide", async () => {
		const wallet = await insertWallet({ available: money(1000) });
		const attempt = () =>
			db.$transaction(async tx => {
				const rows = await tx.$queryRaw<{ available: Prisma.Decimal }[]>`
					SELECT available FROM wallets WHERE user_id = ${wallet.userId} FOR UPDATE`;
				if (rows[0].available.lessThan(100)) return false;
				await tx.$executeRaw`
					UPDATE wallets SET available = ${rows[0].available.minus(100)}::numeric WHERE user_id = ${wallet.userId}`;
				return true;
			});
		const results = await Promise.all(Array.from({ length: 20 }, attempt));
		expect(results.filter(Boolean)).toHaveLength(10);
		expect((await balanceOf(wallet.userId!)).toString()).toBe("0");
	});

	it("a whole purchase (debit, transaction, history) as one transaction, 20 at a time on one wallet: exactly 10 go through", async () => {
		const wallet = await insertWallet({ available: money(1000) });
		const purchase = () =>
			db
				.$transaction(async tx => {
					const after = await take(tx, wallet.userId!, 100);
					if (after === null) throw new Error("Insufficient wallet fund");
					const record = await tx.transaction.create({
						data: {
							id: newId(),
							userId: wallet.userId,
							reference: `ref-${newId()}`,
							amount: money(100),
							balance: after,
							prevBalance: after.plus(100),
							statusText: "success",
						},
					});
					await tx.walletHistory.create({
						data: {
							id: newId(),
							userId: wallet.userId,
							transactionId: record.id,
							amount: money(100),
							balance: after,
							prevBalance: after.plus(100),
						},
					});
					return record.id;
				})
				.then(
					() => true,
					error => {
						if ((error as Error).message !== "Insufficient wallet fund")
							throw error;
						return false;
					}
				);
		const results = await Promise.all(Array.from({ length: 20 }, purchase));
		expect(results.filter(Boolean)).toHaveLength(10);
		expect((await balanceOf(wallet.userId!)).toString()).toBe("0");
		// the refused ten left nothing behind: ten transactions, ten histories, and they add up
		expect(await db.transaction.count()).toBe(10);
		expect(await db.walletHistory.count()).toBe(10);
		const sum = await db.transaction.aggregate({ _sum: { amount: true } });
		expect(sum._sum.amount!.toString()).toBe("1000");
	});

	it("an unguarded add may take a balance below zero (the agent records a purchase that already happened); only a guarded debit refuses", async () => {
		const wallet = await insertWallet({ available: money(50) });
		expect((await add(db, wallet.userId!, -80))!.toString()).toBe("-30");
		expect(await take(db, wallet.userId!, 1)).toBeNull();
	});
});

describe("(b) a conditional claim is won by exactly one caller", () => {
	const pending = async () => {
		const user = await insertUser();
		return db.transaction.create({
			data: {
				id: newId(),
				userId: user.id,
				reference: "ref-1",
				amount: money(500),
				status: false,
				statusText: "pending",
			},
		});
	};

	it("UPDATE ... WHERE id = $1 AND status_text = $2 RETURNING *: 20 concurrent callers, one winner", async () => {
		const row = await pending();
		const claim = () =>
			db.$queryRaw<{ id: string; status_text: string }[]>`
				UPDATE transactions
				SET status_text = 'success', status = true, updated_at = now()
				WHERE id = ${row.id} AND status_text = ${"pending"}
				RETURNING *`;
		const results = await Promise.all(Array.from({ length: 20 }, claim));
		expect(results.filter(r => r.length === 1)).toHaveLength(1);
		expect(results.filter(r => r.length === 0)).toHaveLength(19);
		const winner = results.find(r => r.length === 1)![0];
		expect(winner.id).toBe(row.id);
		expect(winner.status_text).toBe("success");
		expect(
			(await db.transaction.findUniqueOrThrow({ where: { id: row.id } }))
				.statusText
		).toBe("success");
	});

	it("the claim can hand back the row as it WAS (the app's changeIf): the same single winner", async () => {
		const row = await pending();
		const claim = () =>
			db.$queryRaw<{ id: string; status_text: string }[]>`
				WITH old AS (
					SELECT * FROM transactions WHERE id = ${row.id} AND status_text = ${"pending"} FOR UPDATE
				)
				UPDATE transactions t SET status_text = 'success', status = true, updated_at = now()
				FROM old WHERE t.id = old.id
				RETURNING old.*`;
		const results = await Promise.all(Array.from({ length: 20 }, claim));
		const winners = results.filter(r => r.length === 1);
		expect(winners).toHaveLength(1);
		expect(winners[0][0].status_text).toBe("pending"); // as it was, before the claim
	});

	it("a claim on something that is not pending (or does not exist) wins nothing", async () => {
		const row = await pending();
		const claim = (id: string, from: string) =>
			db.$queryRaw<unknown[]>`
				UPDATE transactions SET status_text = 'failed' WHERE id = ${id} AND status_text = ${from} RETURNING *`;
		expect(await claim(row.id, "success")).toHaveLength(0);
		expect(await claim(newId(), "pending")).toHaveLength(0);
		expect(await claim(row.id, "pending")).toHaveLength(1);
		expect(await claim(row.id, "pending")).toHaveLength(0);
	});
});

describe("(c) the funding key rejects a duplicate", () => {
	const funding = (user: { id: string }, fundingKey: string | null) => ({
		id: newId(),
		userId: user.id,
		amount: money(1000),
		data: { event: "charge.success" },
		provider: "paystack",
		fundingKey,
	});

	it("a second funding with the same key is a unique violation (Prisma P2002), and the loser can be told apart", async () => {
		const user = await insertUser();
		await db.pendingHistory.create({ data: funding(user, "paystack:T123") });
		const outcome = await db.pendingHistory
			.create({ data: funding(user, "paystack:T123") })
			.then(
				() => "created",
				(error: Prisma.PrismaClientKnownRequestError) => error.code
			);
		expect(outcome).toBe("P2002");
		expect(await db.pendingHistory.count()).toBe(1);
		// a different provider's reference with the same text is a different key
		await db.pendingHistory.create({ data: funding(user, "flutterwave:T123") });
		expect(await db.pendingHistory.count()).toBe(2);
	});

	it("records without a key (transfers, manual fundings) are not limited: a unique index ignores NULLs, as the partial Mongo index did", async () => {
		const user = await insertUser();
		for (let i = 0; i < 3; i++)
			await db.pendingHistory.create({ data: funding(user, null) });
		expect(await db.pendingHistory.count()).toBe(3);
	});

	it("20 deliveries of the same provider event at once credit the wallet exactly once", async () => {
		const wallet = await insertWallet({ available: money(0) });
		const deliver = () =>
			db
				.$transaction(async tx => {
					// the key goes in FIRST: whoever loses the race fails here, before anything is credited
					await tx.pendingHistory.create({
						data: funding({ id: wallet.userId! }, "paystack:EVENT-1"),
					});
					await add(tx, wallet.userId!, 1000);
				})
				.then(
					() => "credited",
					(error: Prisma.PrismaClientKnownRequestError) => {
						if (error.code === "P2002") return "duplicate";
						throw error;
					}
				);
		const results = await Promise.all(Array.from({ length: 20 }, deliver));
		expect(results.filter(r => r === "credited")).toHaveLength(1);
		expect(results.filter(r => r === "duplicate")).toHaveLength(19);
		expect((await balanceOf(wallet.userId!)).toString()).toBe("1000");
		expect(await db.pendingHistory.count()).toBe(1);
	});

	it("the same, without an error to catch: INSERT ... ON CONFLICT DO NOTHING RETURNING says whether this call is the one that recorded it", async () => {
		const user = await insertUser();
		const record = () =>
			db.$queryRaw<{ id: string }[]>`
				INSERT INTO pending_histories (id, user_id, amount, data, funding_key, updated_at)
				VALUES (${newId()}, ${user.id}, ${money(500)}::numeric, ${JSON.stringify({ ref: 1 })}::jsonb, ${"cebiz:C-9"}, now())
				ON CONFLICT (funding_key) DO NOTHING
				RETURNING id`;
		const results = await Promise.all(Array.from({ length: 20 }, record));
		expect(results.filter(r => r.length === 1)).toHaveLength(1);
		expect(await db.pendingHistory.count()).toBe(1);
	});
});

describe("(d) a failure inside $transaction rolls back everything", () => {
	for (const failAfter of ["debit", "transaction", "history"] as const) {
		it(`an error after the ${failAfter} leaves no record and the balance unchanged`, async () => {
			const wallet = await insertWallet({ available: money(1000) });
			const purchase = () =>
				db.$transaction(async tx => {
					const after = await take(tx, wallet.userId!, 100);
					if (failAfter === "debit") throw new Error("injected");
					const record = await tx.transaction.create({
						data: {
							id: newId(),
							userId: wallet.userId,
							reference: "ref-rollback",
							amount: money(100),
						},
					});
					if (failAfter === "transaction") throw new Error("injected");
					await tx.walletHistory.create({
						data: {
							id: newId(),
							userId: wallet.userId,
							transactionId: record.id,
							amount: money(100),
							balance: after!,
						},
					});
					if (failAfter === "history") throw new Error("injected");
				});
			await expect(purchase()).rejects.toThrow("injected");
			expect((await balanceOf(wallet.userId!)).toString()).toBe("1000");
			expect(await db.transaction.count()).toBe(0);
			expect(await db.walletHistory.count()).toBe(0);
		});
	}

	it("a database error (not just a thrown one) rolls back too: the funding key of a duplicate undoes the credit made before it", async () => {
		const wallet = await insertWallet({ available: money(0) });
		const user = { id: wallet.userId! };
		await db.pendingHistory.create({
			data: {
				id: newId(),
				userId: user.id,
				amount: money(1),
				data: {},
				fundingKey: "paystack:DUP",
			},
		});
		await expect(
			db.$transaction(async tx => {
				await add(tx, user.id, 1000); // credited FIRST, then the duplicate fails
				await tx.pendingHistory.create({
					data: {
						id: newId(),
						userId: user.id,
						amount: money(1000),
						data: {},
						fundingKey: "paystack:DUP",
					},
				});
			})
		).rejects.toMatchObject({ code: "P2002" });
		expect((await balanceOf(user.id)).toString()).toBe("0");
	});

	it("work that ends normally is committed", async () => {
		const wallet = await insertWallet({ available: money(0) });
		await db.$transaction(async tx => {
			await add(tx, wallet.userId!, 10);
			await add(tx, wallet.userId!, 5);
		});
		expect((await balanceOf(wallet.userId!)).toString()).toBe("15");
	});
});

describe("(e) money is exact", () => {
	it("0.1 + 0.2 summed in SQL is 0.30 (a double says 0.30000000000000004)", async () => {
		expect(0.1 + 0.2).not.toBe(0.3);
		const user = await insertUser();
		for (const amount of ["0.10", "0.20"])
			await db.transaction.create({
				data: {
					id: newId(),
					userId: user.id,
					reference: "r",
					amount: money(amount),
				},
			});
		const rows = await db.$queryRaw<{ total: string; exact: Prisma.Decimal }[]>`
			SELECT SUM(amount)::text AS total, SUM(amount) AS exact FROM transactions`;
		expect(rows[0].total).toBe("0.30"); // numeric(14,2) keeps two places
		expect(rows[0].exact.toFixed(2)).toBe("0.30");
		expect(rows[0].exact.equals(money("0.3"))).toBe(true);
	});

	it("0.1 added ten times is exactly 1.00 (a double: 0.9999999999999999)", async () => {
		expect([...Array(10)].reduce(sum => sum + 0.1, 0)).not.toBe(1);
		const wallet = await insertWallet({ available: money(0) });
		for (let i = 0; i < 10; i++) await add(db, wallet.userId!, "0.1");
		expect((await balanceOf(wallet.userId!)).toFixed(2)).toBe("1.00");
		const raw = await db.$queryRaw<{ available: string }[]>`
			SELECT available::text FROM wallets WHERE user_id = ${wallet.userId}`;
		expect(raw[0].available).toBe("1.00");
	});

	it("returns numeric(14,2) with two places, and a value written with more is rounded by the column (the repository rounds first)", async () => {
		const wallet = await insertWallet({ available: money("12.5") });
		expect(
			(
				await db.$queryRaw<
					{ v: string }[]
				>`SELECT available::text AS v FROM wallets WHERE id = ${wallet.id}`
			)[0].v
		).toBe("12.50");
		await add(db, wallet.userId!, "0.005"); // half a kobo: PostgreSQL rounds half away from zero
		expect((await balanceOf(wallet.userId!)).toFixed(2)).toBe("12.51");
		await db.wallet.update({
			where: { id: wallet.id },
			data: { available: money("1.004") },
		});
		expect((await balanceOf(wallet.userId!)).toFixed(2)).toBe("1.00");
	});

	it("holds a thousand million with two places, and refuses more than the column can hold", async () => {
		const wallet = await insertWallet({ available: money("999999999999.99") });
		expect((await balanceOf(wallet.userId!)).toFixed(2)).toBe(
			"999999999999.99"
		);
		await expect(add(db, wallet.userId!, "0.01")).rejects.toThrow();
		expect((await balanceOf(wallet.userId!)).toFixed(2)).toBe(
			"999999999999.99"
		);
	});

	it("a percentage (numeric(7,4)) keeps its fraction: 0.125 percent of 1,000.00 is 1.25", async () => {
		const settings = await db.settings.create({
			data: { id: newId(), mtnCommission: money("0.125") },
		});
		const rows = await db.$queryRaw<{ commission: Prisma.Decimal }[]>`
			SELECT round(1000.00 * mtn_commission / 100, 2) AS commission FROM settings WHERE id = ${settings.id}`;
		expect(rows[0].commission.toFixed(2)).toBe("1.25");
	});
});

describe("(f) ids are text, and references are checked", () => {
	it("a row takes a 24-character id from newId() or from an ObjectId, and gives the same text back", async () => {
		const fromMongo = new ObjectId().toString();
		const mine = newId();
		const a = await insertUser({ id: mine });
		const b = await insertUser({ id: fromMongo });
		expect(a.id).toBe(mine);
		expect(b.id).toBe(fromMongo);
		expect(typeof a.id).toBe("string");
		expect(
			(await db.user.findUniqueOrThrow({ where: { id: fromMongo } })).id
		).toBe(fromMongo);
	});

	it("refuses an id that is not 24 lowercase hex characters (the check constraint), and one that is too long", async () => {
		for (const bad of [
			"not-an-id",
			newId().toUpperCase(),
			"a".repeat(23),
			"550e8400-e29b-41d4-a716-446655440000",
		])
			await expect(insertUser({ id: bad })).rejects.toThrow();
		expect(await db.user.count()).toBe(0);
	});

	it("rejects a row whose reference points at nothing (an orphan): a foreign key violation, P2003", async () => {
		const orphan = () =>
			db.transaction.create({
				data: {
					id: newId(),
					userId: newId(), // a well-formed id that no user has
					reference: "r",
					amount: money(1),
				},
			});
		await expect(orphan()).rejects.toMatchObject({ code: "P2003" });
		expect(await db.transaction.count()).toBe(0);
		// the same row is fine once the person exists
		const user = await insertUser();
		await expect(
			db.transaction.create({
				data: {
					id: newId(),
					userId: user.id,
					reference: "r",
					amount: money(1),
				},
			})
		).resolves.toBeTruthy();
	});

	it("leaves a polymorphic reference unconstrained: a history may point at a transaction OR a become-agent request", async () => {
		const user = await insertUser();
		const elsewhere = newId(); // the id of a BecomeAgent row, which is not in `transactions`
		await expect(
			db.walletHistory.create({
				data: {
					id: newId(),
					userId: user.id,
					transactionId: elsewhere,
					transPath: "BecomeAgent",
				},
			})
		).resolves.toBeTruthy();
	});

	it("matches ids by exact text (the application refuses upper case before it gets here)", async () => {
		const user = await insertUser();
		expect(
			await db.user.findUnique({ where: { id: user.id.toUpperCase() } })
		).toBeNull();
	});
});
