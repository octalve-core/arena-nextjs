import { defineConfig } from "vitest/config";
import path from "node:path";

// Integration tests: the real API dispatcher against a real MongoDB (`pnpm db:up`), no browser.
// Each file creates and drops its own throwaway database.
export default defineConfig({
	resolve: { alias: { "@": path.resolve(__dirname, "src") } },
	test: {
		environment: "node",
		include: ["tests/integration/**/*.test.ts"],
		globalSetup: ["tests/postgres/global-setup.ts"],
		setupFiles: ["tests/support/integration-setup.ts"],
		testTimeout: 30_000,
		hookTimeout: 30_000,
		fileParallelism: false,
		reporters: ["default", "junit"],
		outputFile: { junit: "out/vitest/integration-junit.xml" },
	},
});
