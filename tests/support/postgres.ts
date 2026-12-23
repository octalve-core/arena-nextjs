// What a PostgreSQL test needs (ADR 0015). Import it before anything from "@/server/...": its first import is db-env,
// which points DATABASE_URL at the test database and blanks the pooled address.
//
//   const { db } = ...                 a client hard-wired to the TEST database, whatever the environment says
//   resetDatabase()                    empties every table; call it in `beforeEach` (or `beforeAll`)
//   id(), insertUser(), insertWallet() the smallest valid rows, for tests that are about something else
import "./db-env";
import { Prisma } from "@/server/generated/prisma/client";
import { newId } from "@/server/lib/new-id";
import { createPrismaClient } from "@/server/lib/prisma";
import { TEST_DATABASE_NAME, TEST_DATABASE_URL } from "./db-env";

export { Prisma, newId };
export const db = createPrismaClient(TEST_DATABASE_URL);

/** Refuses to go on unless the connection really is the test database (the guard has run, this checks the server). */
export async function assertTestDatabase(): Promise<void> {
	const rows = await db.$queryRaw<
		{ name: string }[]
	>`SELECT current_database() AS name`;
	const name = rows[0]?.name;
	if (name !== TEST_DATABASE_NAME || !name.endsWith("_test"))
		throw new Error(
			`Refusing to touch database "${name}": tests only run against a *_test database.`
		);
}

/**
 * Empties every application table (everything but Prisma's own migration ledger), so a file starts from a fresh
 * install. It finds the tables instead of listing them, so it cannot go stale when a model is added. The names come
 * from the server's catalogue, never from input; they are quoted because an identifier cannot be a parameter.
 */
export async function resetDatabase(): Promise<void> {
	await assertTestDatabase();
	const tables = await db.$queryRaw<{ tablename: string }[]>`
		SELECT tablename FROM pg_tables
		WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
	if (tables.length === 0) return;
	const list = tables
		.map(t => `"${t.tablename.replace(/"/g, '""')}"`)
		.join(", ");
	await db.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(++counter).toString(36)}`;

/** A user with everything the table requires. `privilege: "agent"` needs no BVN. */
export function insertUser(
	overrides: Partial<Prisma.UserUncheckedCreateInput> = {}
) {
	const n = unique();
	return db.user.create({
		data: {
			id: newId(),
			firstName: "Ada",
			lastName: "Obi",
			email: `ada-${n}@example.test`,
			telephone: `080${n}`,
			bvn: `22${n}`,
			password: "hashed-password",
			...overrides,
		},
	});
}

/** A wallet (and the person it belongs to, unless `userId` is given). */
export async function insertWallet(
	overrides: Partial<Prisma.WalletUncheckedCreateInput> = {}
) {
	const userId = overrides.userId ?? (await insertUser()).id;
	return db.wallet.create({
		data: {
			id: newId(),
			wallet_id: `W${unique()}`,
			userId,
			...overrides,
		},
	});
}
