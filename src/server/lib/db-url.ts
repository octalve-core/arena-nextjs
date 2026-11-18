// Which PostgreSQL address each part of the system uses (ADR 0015). Modelled on the owner's AlEemaan project
// (src/lib/db-url.ts and tests/support/env.ts there). Three variables:
//
//   DATABASE_URL         the DIRECT address. Migrations, the command line and operator scripts use it, and so does the
//                        running app when the next variable is not set.
//   DATABASE_URL_POOLED  the pooler's address (on Neon, the `-pooler` host). When set, the RUNNING app uses it, so
//                        serverless instances share the database's connections. A pooler in transaction mode cannot
//                        hold the session lock a migration takes, which is why migrations never see this address.
//   TEST_DATABASE_URL    where tests run. Its database name must end in `_test`; without it, tests use DATABASE_URL
//                        with `_test` appended to the database name.
//
// Everything here fails closed on a mistake, and every message names a variable and never repeats a value (an
// address holds a password).

type Env = Record<string, string | undefined>;

const POSTGRES = /^postgres(ql)?:\/\//i;

/** The database name an address points at, or null when it is not an address. */
function databaseOf(address: string): string | null {
	try {
		return decodeURIComponent(new URL(address).pathname.replace(/^\//, ""));
	} catch {
		return null;
	}
}

const isPostgresAddress = (address: string) =>
	POSTGRES.test(address) && databaseOf(address) !== null;

/** A variable's value, or undefined when it is not set. A blank value means "not set". */
const given = (env: Env, name: string): string | undefined =>
	env[name]?.trim() || undefined;

/** The direct address (migrations, the CLI, scripts). Throws when it is missing or is not a PostgreSQL address. */
export function directDatabaseUrl(env: Env = process.env): string {
	const direct = given(env, "DATABASE_URL");
	if (!direct) throw new Error("DATABASE_URL is not set.");
	if (!isPostgresAddress(direct))
		throw new Error("DATABASE_URL must be a postgresql:// address.");
	return direct;
}

/**
 * The address the RUNNING app connects to: the pooled one when it is set, otherwise the direct one.
 * Throws when neither is usable, when the pooled one is not a PostgreSQL address, or when it names a different
 * database from the direct one (a pooled address left over from another environment would send the app to a
 * different database from the one that was migrated, and show only as strange data).
 */
export function runtimeDatabaseUrl(env: Env = process.env): string {
	const pooled = given(env, "DATABASE_URL_POOLED");
	if (!pooled) return directDatabaseUrl(env);
	if (!isPostgresAddress(pooled))
		throw new Error("DATABASE_URL_POOLED must be a postgresql:// address.");
	const direct = given(env, "DATABASE_URL");
	if (
		direct &&
		databaseOf(direct) !== null &&
		databaseOf(direct) !== databaseOf(pooled)
	)
		throw new Error(
			"DATABASE_URL_POOLED and DATABASE_URL must name the same database."
		);
	return pooled;
}

/**
 * The address tests run against. TEST_DATABASE_URL when set (its database name must end in `_test`), otherwise
 * DATABASE_URL with `_test` appended to the database name. Idempotent: a name that already ends in `_test` is left
 * alone, which matters because the result is written back to DATABASE_URL and read again in every worker process.
 */
export function testDatabaseUrl(env: Env = process.env): string {
	const explicit = given(env, "TEST_DATABASE_URL");
	const base = explicit ?? given(env, "DATABASE_URL");
	if (!base) throw new Error("Set DATABASE_URL (or TEST_DATABASE_URL).");
	if (!isPostgresAddress(base))
		throw new Error(
			`${explicit ? "TEST_DATABASE_URL" : "DATABASE_URL"} must be a postgresql:// address.`
		);
	const url = new URL(base);
	const name = databaseOf(base) as string;
	if (!name.endsWith("_test")) {
		if (explicit)
			throw new Error(
				'TEST_DATABASE_URL must name a database ending in "_test".'
			);
		url.pathname = `/${name}_test`;
	}
	return url.toString();
}
