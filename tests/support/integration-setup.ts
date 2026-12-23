// Runs before every integration test file. The people, money and notifications are PostgreSQL rows (ADR 0015): it
// points the application at the TEST database (never a hosted one: tests/support/test-database.ts) and starts each
// file from empty tables, as a file's own throwaway MongoDB database does for the records not moved yet.
import { afterAll, beforeAll } from "vitest";

beforeAll(async () => {
	const { resetDatabase } = await import("./postgres");
	await resetDatabase();
});
afterAll(async () => {
	const { disconnectPrisma } = await import("@/server/lib/prisma");
	await disconnectPrisma();
});
