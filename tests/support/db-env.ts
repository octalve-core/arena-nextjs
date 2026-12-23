// Environment for every test that touches PostgreSQL (ADR 0015). Import this BEFORE anything from "@/server/..." in
// such a test: it points DATABASE_URL at the TEST database, so application code imported in-process can never reach
// the development database, and it blanks the pooled address so a hosted one left in a shell or in `.env.local` can
// never win over it. Modelled on the AlEemaan project's tests/support/env.ts. The rules (a `_test` name, this
// machine only, nothing hosted) are in test-database.ts, where they are unit-tested.
import { resolveTestDatabase } from "./test-database";

// Developer machines keep settings in .env.local; CI provides real environment variables directly.
for (const file of [".env.local", ".env"]) {
	try {
		process.loadEnvFile(file);
	} catch {
		// no such file: fine
	}
}

const resolved = resolveTestDatabase();
export const TEST_DATABASE_URL = resolved.url;
export const TEST_DATABASE_NAME = resolved.name;

// From here on, anything in this process that reads DATABASE_URL gets the test database. It is idempotent: this module
// is evaluated again in every worker, where TEST_DATABASE_URL (when given) is the same and DATABASE_URL was rewritten.
process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.TEST_DATABASE_URL = TEST_DATABASE_URL;
// Set to the EMPTY string, not deleted: `next start` reads `.env*` for any variable that is absent from the
// environment, and an empty one blocks that.
process.env.DATABASE_URL_POOLED = "";

/** Environment for a server under test: complete on purpose, nothing from a developer's shell may change what is tested. */
export function serverDatabaseEnv(): Record<string, string> {
	return {
		DATABASE_URL: TEST_DATABASE_URL,
		DATABASE_URL_POOLED: "", // never a hosted address for a server under test
	};
}
