// Runs once before the PostgreSQL tests: makes sure the `_test` database exists on the local server and has every
// migration applied. Nothing else touches a database from here, and it can only reach the one the guard allows
// (tests/support/test-database.ts: a `_test` name, on this machine).
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import pg from "pg";
import {
	TEST_DATABASE_NAME,
	TEST_DATABASE_URL,
	serverDatabaseEnv,
} from "../support/db-env";

const require = createRequire(import.meta.url);

/** `CREATE DATABASE` takes an identifier, which cannot be a parameter; the guard already allowed only [A-Za-z0-9_]*_test. */
async function createDatabaseIfMissing() {
	// The server's own `postgres` database, same login: the test database may not exist yet.
	const maintenance = new URL(TEST_DATABASE_URL);
	maintenance.pathname = "/postgres";
	const client = new pg.Client({
		connectionString: maintenance.toString(),
		connectionTimeoutMillis: 15_000,
	});
	try {
		await client.connect();
	} catch (error) {
		throw new Error(
			`Cannot reach PostgreSQL for the tests (${(error as Error).message}). Start it with \`pnpm db:up\` (or set ARENA_PG_PORT / TEST_DATABASE_URL to where it listens).`
		);
	}
	try {
		const found = await client.query(
			"SELECT 1 FROM pg_database WHERE datname = $1",
			[TEST_DATABASE_NAME]
		);
		if (found.rowCount === 0)
			await client.query(`CREATE DATABASE "${TEST_DATABASE_NAME}"`);
	} finally {
		await client.end();
	}
}

/** The migrations as they are deployed (`prisma migrate deploy`), not a copy of their effect. */
function applyMigrations() {
	const prisma = require.resolve("prisma/build/index.js");
	const result = spawnSync(process.execPath, [prisma, "migrate", "deploy"], {
		cwd: path.resolve(__dirname, "../.."),
		env: { ...process.env, ...serverDatabaseEnv() },
		encoding: "utf8",
	});
	if (result.status !== 0)
		throw new Error(
			`prisma migrate deploy failed on the test database:\n${result.stdout}\n${result.stderr}`
		);
}

export default async function setup() {
	await createDatabaseIfMissing();
	applyMigrations();
}
