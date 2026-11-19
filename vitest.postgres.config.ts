import { defineConfig } from "vitest/config";
import path from "node:path";

// PostgreSQL tests (ADR 0015): the real schema, through Prisma, against a real PostgreSQL (`pnpm db:up`), no browser and
// no MongoDB. They are the contract the stage 3 repositories must pass (tests/postgres/money-guarantees.test.ts).
//
// Only ever against a `_test` database on this machine (tests/support/test-database.ts): the global setup creates it
// when it is missing and applies the migrations; every file empties the tables before it starts
// (tests/support/postgres.ts). Files run one at a time because they share that one database.
export default defineConfig({
	resolve: { alias: { "@": path.resolve(__dirname, "src") } },
	test: {
		environment: "node",
		include: ["tests/postgres/**/*.test.ts"],
		globalSetup: ["tests/postgres/global-setup.ts"],
		testTimeout: 30_000,
		hookTimeout: 120_000,
		fileParallelism: false,
		reporters: ["default", "junit"],
		outputFile: { junit: "out/vitest/postgres-junit.xml" },
	},
});
