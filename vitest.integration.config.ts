import { configDefaults, defineConfig } from "vitest/config";
import path from "node:path";

// Integration tests: the real API dispatcher against a real MongoDB (`pnpm db:up`), no browser.
// Each file creates and drops its own throwaway database.
// With the core on PostgreSQL (`DATA_STORE_CORE=postgres`) the files that exist to test the MongoDB repositories on a
// real MongoDB are left out: the same contracts run against PostgreSQL itself (`pnpm test:postgres`).
const onPostgres = process.env.DATA_STORE_CORE?.trim() === "postgres";
const mongoRepositories = [
	"tests/integration/*-repository.test.ts",
	"tests/integration/*-repositories.test.ts",
];

export default defineConfig({
	resolve: { alias: { "@": path.resolve(__dirname, "src") } },
	test: {
		environment: "node",
		include: ["tests/integration/**/*.test.ts"],
		exclude: onPostgres
			? [...configDefaults.exclude, ...mongoRepositories]
			: configDefaults.exclude,
		setupFiles: ["tests/support/integration-setup.ts"],
		testTimeout: 30_000,
		hookTimeout: 30_000,
		fileParallelism: false,
		reporters: ["default", "junit"],
		outputFile: { junit: "out/vitest/integration-junit.xml" },
	},
});
