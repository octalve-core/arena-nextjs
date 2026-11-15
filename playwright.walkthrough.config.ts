import { defineConfig } from "@playwright/test";

// The full walkthrough: ONE test, ONE browser context, ONE recording, against a PRODUCTION build and an EMPTY
// database. Started by `pnpm walkthrough` (scripts/walkthrough.mjs), which resets the database, builds, starts
// the app and the mock VTU provider, runs this, and turns the result into out/walkthrough/.
// Kept apart from playwright.config.ts so `pnpm e2e` never picks it up.
const VIEWPORT = { width: 1366, height: 768 };

export default defineConfig({
	testDir: "./tests/walkthrough",
	// WT_SPEC=scratch is the development loop (one chapter against the data a full run left behind); the
	// deliverable only ever comes from journey.spec.ts
	testMatch:
		process.env.WT_SPEC === "scratch" ? "scratch.spec.ts" : "journey.spec.ts",
	outputDir: "out/walkthrough/_pw",
	timeout: 30 * 60_000,
	expect: { timeout: 15_000 },
	fullyParallel: false,
	workers: 1,
	retries: 0, // a retry would be a second run: the deliverable is ONE uninterrupted run
	reporter: [["list"]],
	use: {
		baseURL: process.env.WT_BASE_URL ?? "http://127.0.0.1:3300",
		viewport: VIEWPORT,
		video: { mode: "on", size: VIEWPORT },
		trace: "off",
		colorScheme: "light",
		actionTimeout: 20_000,
		navigationTimeout: 45_000,
	},
});
