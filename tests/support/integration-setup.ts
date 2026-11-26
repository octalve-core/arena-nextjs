// Runs before every integration test file. With the core on PostgreSQL (DATA_STORE_CORE=postgres) it points the
// application at the TEST database (never a hosted one: tests/support/test-database.ts) and starts each file from
// empty tables, as a file's own throwaway MongoDB database does for the rest.
import { beforeAll, afterAll } from "vitest";

if (process.env.DATA_STORE_CORE?.trim() === "postgres") {
	beforeAll(async () => {
		const { resetDatabase } = await import("./postgres");
		await resetDatabase();
	});
	afterAll(async () => {
		const { disconnectPrisma } = await import("@/server/lib/prisma");
		await disconnectPrisma();
	});
}
