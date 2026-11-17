import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
	resolve: { alias: { "@": path.resolve(__dirname, "src") } },
	test: {
		environment: "node",
		include: ["tests/unit/**/*.test.ts"],
		// no database in unit tests: a unit of work is emulated (see the helper)
		setupFiles: ["tests/unit/helpers/unit-of-work.ts"],
		testTimeout: 15_000,
		// two files import the whole API in a hook; with every file loading at once that takes longer than 10 s
		hookTimeout: 60_000,
		reporters: ["default", "junit"],
		outputFile: { junit: "out/vitest/junit.xml" },
	},
});
