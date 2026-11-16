import type { Pool, PoolClient } from "pg";

/**
 * The wallet repository (src/server/repositories/wallet.repository.ts) on Postgres: same operations, same
 * contract ("returns the wallet AFTER the change, or null when a guarded take could not be made").
 *
 * What changes is what the database can do for us:
 *  - every single-row change is still ONE statement (`SET x = x - $n WHERE ... AND x >= $n`), which Postgres
 *    makes atomic by locking the row and re-checking the WHERE after any wait;
 *  - several changes can now be ONE transaction (see purchase.pg.ts), so "put everything back if a later step
 *    fails" is the database's rollback instead of hand-written compensation.
 */
export type Domain = "live" | "test";
export type Pocket = "available" | "commission" | "bonus" | "referral";

// Column names come from this closed list only, never from input: they cannot be bound as parameters.
const POCKETS = ["available", "commission", "bonus", "referral"] as const;
export const columnFor = (domain: Domain, pocket: Pocket): string => {
	if (!POCKETS.includes(pocket)) throw new Error(`unknown pocket ${pocket}`);
	return domain === "test" ? `test_${pocket}` : pocket;
};

type Db = Pick<Pool | PoolClient, "query">;

export const walletRepositoryPg = (db: Db) => ({
	create: async (userId: string, walletId: string) =>
		(
			await db.query(
				"insert into wallets (user_id, wallet_id) values ($1, $2) returning *",
				[userId, walletId]
			)
		).rows[0],

	findByUser: async (userId: string) =>
		(await db.query("select * from wallets where user_id = $1", [userId]))
			.rows[0] ?? null,

	/** Takes `amount` from a pocket only if it is there. Returns the updated wallet, or null. */
	take: async (
		userId: string,
		domain: Domain,
		pocket: Pocket,
		amount: number
	) => {
		const col = columnFor(domain, pocket);
		const { rows } = await db.query(
			`update wallets set ${col} = ${col} - $2 where user_id = $1 and ${col} >= $2 returning *`,
			[userId, amount]
		);
		return rows[0] ?? null;
	},

	/** Adds `amount` to a pocket (negative removes, without a guard). */
	add: async (
		userId: string,
		domain: Domain,
		pocket: Pocket,
		amount: number
	) => {
		const col = columnFor(domain, pocket);
		const { rows } = await db.query(
			`update wallets set ${col} = ${col} + $2 where user_id = $1 returning *`,
			[userId, amount]
		);
		return rows[0] ?? null;
	},

	/**
	 * Moves everything in a pocket to the spendable balance and says how much moved. Mongo needs a read followed
	 * by an update pinned to the amount that was read (and gives up if it changed); here it is one statement that
	 * reads the pocket under the row lock it is about to write.
	 */
	sweepToAvailable: async (
		userId: string,
		domain: Domain,
		pocket: Exclude<Pocket, "available">
	) => {
		const from = columnFor(domain, pocket);
		const to = columnFor(domain, "available");
		const { rows } = await db.query(
			`with old as (select id, ${from} as moved from wallets where user_id = $1 and ${from} > 0 for update)
			 update wallets w set ${to} = w.${to} + old.moved, ${from} = 0
			 from old where w.id = old.id
			 returning w.*, old.moved`,
			[userId]
		);
		const row = rows[0];
		return row
			? { wallet: row, moved: Number(row.moved) }
			: { wallet: null, moved: 0 };
	},

	debit: (...a: [string, Domain, number]) =>
		walletRepositoryPg(db).take(a[0], a[1], "available", a[2]),
	credit: (...a: [string, Domain, number]) =>
		walletRepositoryPg(db).add(a[0], a[1], "available", a[2]),
});
