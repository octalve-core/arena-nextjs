// Which PostgreSQL database a test may use (ADR 0015, docs/postgres-migration.md "Tests never reach a hosted
// database"). Pure: a function of the environment it is given, so the safety rules are unit-tested
// (tests/unit/test-database.test.ts) and `tests/support/db-env.ts` only applies them.
//
// The rules fail closed, every one of them an error and not a guess:
//   1. the database name ends in `_test`;
//   2. the host is THIS machine (localhost, 127.x.x.x, ::1, host.docker.internal): a Neon, RDS or any other hosted
//      address is refused even when its database is called `..._test`, because a test empties its tables;
//   3. DATABASE_URL (the development database) and DATABASE_URL_POOLED (a hosted pooler) play no part: when
//      TEST_DATABASE_URL is not set the tests use the local compose database, never "DATABASE_URL plus _test".
//
// Messages name variables and never repeat a value (an address holds a password).
import { testDatabaseUrl } from "../../src/server/lib/db-url";

type Env = Record<string, string | undefined>;

export const LOCAL_TEST_DATABASE_NAME = "arena_test";

/** The compose database (`pnpm db:up`): its login is public (docker-compose.yml), 5433 unless ARENA_PG_PORT says otherwise. */
export function localTestDatabaseUrl(env: Env = process.env): string {
	const port = env.ARENA_PG_PORT?.trim() || "5433";
	if (!/^\d{2,5}$/.test(port))
		throw new Error("ARENA_PG_PORT must be a port number.");
	return `postgresql://arena:arena@127.0.0.1:${port}/${LOCAL_TEST_DATABASE_NAME}`;
}

const LOCAL_HOSTS = new Set([
	"localhost",
	"::1",
	"[::1]",
	"host.docker.internal",
]);

/** Is this host this machine? (An address of 127.0.0.0/8 or a name that only ever means loopback.) */
export function isLocalHost(hostname: string): boolean {
	const host = hostname.trim().toLowerCase();
	if (LOCAL_HOSTS.has(host)) return true;
	return /^127(\.\d{1,3}){3}$/.test(host);
}

export interface TestDatabase {
	/** the address, ending in a `_test` database on this machine */
	url: string;
	/** the database's name */
	name: string;
}

export function resolveTestDatabase(env: Env = process.env): TestDatabase {
	const explicit = env.TEST_DATABASE_URL?.trim();
	// Rule 1, and "is a PostgreSQL address", are the connection-string module's (db-url.ts).
	const url = explicit
		? testDatabaseUrl({ TEST_DATABASE_URL: explicit })
		: localTestDatabaseUrl(env);
	const parsed = new URL(url);
	// Rule 2.
	if (!isLocalHost(parsed.hostname))
		throw new Error(
			"TEST_DATABASE_URL must point at this machine (localhost or 127.0.0.1): tests never run against a hosted database."
		);
	const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
	// Rule 1 once more, for the default, and a name that is safe to put in `CREATE DATABASE` (global-setup).
	if (!/^[A-Za-z0-9_]*_test$/.test(name))
		throw new Error(
			'TEST_DATABASE_URL must name a database ending in "_test" (letters, digits and underscores only).'
		);
	return { url, name };
}
