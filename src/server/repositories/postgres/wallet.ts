import { randomBytes } from "node:crypto";
import { Prisma } from "../../lib/prisma";
import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { balances, money, num, plain } from "./values";
import type { Domain, Pocket, WalletRepository } from "../wallet.repository";

/**
 * The wallet repository on PostgreSQL (ADR 0015, stage 3). Same methods, same answers as the MongoDB one, and the
 * same promise: every balance change is ONE statement that checks and changes together (the guarantees in
 * tests/postgres/money-guarantees.test.ts), and every method answers with the wallet AFTER the change, read in that
 * statement (`RETURNING`), never with a later read that another request could have changed.
 *
 * Amounts are bound as `Prisma.Decimal` and cast `::numeric`, never as a JavaScript double (values.ts). The column
 * name in a statement comes from `column()`, a fixed list, never from the caller.
 */

/** A wallet as the code above the repository sees it (what the Mongoose document gave). */
export const walletRecord = (row: Record<string, any> | null | undefined) => {
	if (!row) return null;
	return plain(
		{
			_id: row.id,
			id: row.id,
			slug: row.slug ?? undefined,
			wallet_id: row.wallet_id,
			external_cebiz: row.external_cebiz,
			user: row.userId ?? row.user_id ?? null,
			...balances(row, [
				"bonus",
				"referral",
				"commission",
				"available",
				"test_bonus",
				"test_referral",
				"test_commission",
				"test_available",
			]),
			statusText: row.statusText ?? row.status_text,
			status: row.status,
			wallet_pin: row.wallet_pin,
			monnifyAccount: row.monnifyAccount ?? row.monnify_account ?? null,
			customeridentification: row.customeridentification ?? undefined,
			createdAt: row.createdAt ?? row.created_at,
			updatedAt: row.updatedAt ?? row.updated_at,
		},
		// ISS-0050: a wallet reached through a populate must not carry the hash of the transaction PIN; the JSON says
		// only whether one is set. PIN checks read `wallet.wallet_pin` itself, never the JSON.
		json => ({ ...json, wallet_pin: !!json.wallet_pin })
	);
};

/** The columns a pocket is stored in: a fixed list, so a statement never has a caller's text in it. */
const COLUMNS: Record<string, Prisma.Sql> = {
	available: Prisma.sql`"available"`,
	commission: Prisma.sql`"commission"`,
	bonus: Prisma.sql`"bonus"`,
	referral: Prisma.sql`"referral"`,
	test_available: Prisma.sql`"test_available"`,
	test_commission: Prisma.sql`"test_commission"`,
	test_bonus: Prisma.sql`"test_bonus"`,
	test_referral: Prisma.sql`"test_referral"`,
};
const column = (domain: Domain, pocket: Pocket): Prisma.Sql => {
	const found = COLUMNS[domain === "test" ? `test_${pocket}` : pocket];
	if (!found) throw new Error(`Unknown wallet pocket "${pocket}"`);
	return found;
};

const userKey = idOf;

const first = async (rows: Promise<Record<string, any>[]>) =>
	walletRecord((await rows)[0]);

const slugFor = (walletId: string) =>
	`${walletId.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${randomBytes(4).toString("hex").slice(0, 7)}`;

export const postgresWalletRepository: WalletRepository = {
	findByUser: async userId => {
		const id = userKey(userId);
		return id
			? walletRecord(await exec().wallet.findUnique({ where: { userId: id } }))
			: null;
	},
	findByWalletId: async walletId =>
		typeof walletId === "string"
			? walletRecord(
					await exec().wallet.findUnique({ where: { wallet_id: walletId } })
				)
			: null,
	findById: async id => {
		const key = userKey(id);
		return key
			? walletRecord(await exec().wallet.findUnique({ where: { id: key } }))
			: null;
	},

	/** Opens a wallet (every balance zero). Rejects when the person already has one or the ID is taken. */
	create: async (userId, walletId) =>
		walletRecord(
			await exec().wallet.create({
				data: {
					id: newId(),
					userId: userKey(userId),
					wallet_id: String(walletId).trim(),
					slug: slugFor(String(walletId)),
				},
			})
		),
	remove: async id => {
		const key = userKey(id);
		if (!key) return null;
		const rows = await exec().$queryRaw<Record<string, any>[]>`
			DELETE FROM wallets WHERE id = ${key} RETURNING *`;
		return walletRecord(rows[0]);
	},

	// Things a wallet knows that are not money.
	setPin: async (id, hashedPin) =>
		walletRecord(await update(id, { wallet_pin: String(hashedPin) })),
	setMonnifyAccount: async (id, monnifyAccount) =>
		walletRecord(
			await update(id, {
				monnifyAccount: json(monnifyAccount),
			})
		),
	setCebizWallet: async (id, external_cebiz) =>
		walletRecord(
			await update(id, { external_cebiz: String(external_cebiz ?? "") })
		),
	setCustomerIdentification: async (id, customeridentification) =>
		walletRecord(
			await update(id, {
				customeridentification: json(customeridentification),
			})
		),
	clearPin: async userId => {
		const key = userKey(userId);
		if (!key) return null;
		const rows = await exec().$queryRaw<Record<string, any>[]>`
			UPDATE wallets SET wallet_pin = '', updated_at = now()
			WHERE user_id = ${key} RETURNING *`;
		return walletRecord(rows[0]);
	},

	/** Takes `amount` from a pocket only if it is there. Returns the updated wallet, or null. */
	take: async (userId, domain, pocket, amount) => {
		const key = userKey(userId);
		if (!key) return null;
		const col = column(domain, pocket);
		const sum = money(amount);
		// "take a negative amount" would GIVE money, and pass the guard (balance >= -5): never by this method
		if (sum.isNegative())
			throw new RangeError("An amount to take cannot be negative");
		return first(exec().$queryRaw<Record<string, any>[]>`
			UPDATE wallets
			SET ${col} = ${col} - ${sum}::numeric, updated_at = now()
			WHERE user_id = ${key} AND ${col} >= ${sum}::numeric
			RETURNING *`);
	},

	/** Adds `amount` to a pocket (negative removes, without a guard: for undoing an earlier `add`). */
	add: async (userId, domain, pocket, amount) => {
		const key = userKey(userId);
		if (!key) return null;
		const col = column(domain, pocket);
		return first(exec().$queryRaw<Record<string, any>[]>`
			UPDATE wallets
			SET ${col} = ${col} + ${money(amount)}::numeric, updated_at = now()
			WHERE user_id = ${key}
			RETURNING *`);
	},

	/**
	 * Moves everything in a pocket to the spendable balance in one statement and returns how much moved (0 when the
	 * pocket was empty). The pocket's row is locked while its amount is read, so the amount moved is exactly the amount
	 * that was there; two requests at once move it once.
	 */
	sweepToAvailable: async (userId, domain, pocket) => {
		const key = userKey(userId);
		if (!key) return { wallet: null, moved: 0 };
		const from = column(domain, pocket);
		const to = column(domain, "available");
		const rows = await exec().$queryRaw<Record<string, any>[]>`
			WITH old AS (
				SELECT id, ${from} AS amount FROM wallets
				WHERE user_id = ${key} AND ${from} > 0
				FOR UPDATE
			)
			UPDATE wallets w
			SET ${from} = 0, ${to} = w.${to} + old.amount, updated_at = now()
			FROM old
			WHERE w.id = old.id
			RETURNING w.*, old.amount AS moved_amount`;
		if (rows[0])
			return {
				wallet: walletRecord(rows[0]),
				moved: num(rows[0].moved_amount),
			};
		// Nothing to move (or no wallet): the wallet as it is.
		return {
			wallet: await postgresWalletRepository.findByUser(userId),
			moved: 0,
		};
	},

	/** Takes `amount` from the spendable balance only if it is there. Returns the updated wallet, or null. */
	debit: async (userId, domain, amount) =>
		postgresWalletRepository.take(userId, domain, "available", amount),

	/** Gives `amount` to the spendable balance (a funding, or a refund). */
	credit: async (userId, domain, amount) =>
		postgresWalletRepository.add(userId, domain, "available", amount),

	/** Adds (or, negative, removes) commission earned. */
	addCommission: async (userId, domain, amount) =>
		postgresWalletRepository.add(userId, domain, "commission", amount),
};

/** An object for a `jsonb` column: `null` means SQL NULL, not the JSON value null. */
const json = (value: unknown) =>
	value === null || value === undefined
		? Prisma.DbNull
		: (value as Prisma.InputJsonValue);

/** `findByIdAndUpdate`: the row after the change, or null when there is no such row. */
const update = async (id: unknown, data: Prisma.WalletUncheckedUpdateInput) => {
	const key = userKey(id);
	if (!key) return null;
	try {
		return await exec().wallet.update({ where: { id: key }, data });
	} catch (error: any) {
		if (error?.code === "P2025") return null; // no such wallet
		throw error;
	}
};
