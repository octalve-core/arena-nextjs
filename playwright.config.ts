import { defineConfig, devices } from "@playwright/test";

// Fast loop: PW_PORT=3100 pnpm e2e   (starts `next dev` itself, reuses a running one)
// Release check: PW_PROD=1 pnpm e2e  (builds, then runs `next start`)
const port = Number(process.env.PW_PORT || 3100);
const prod = process.env.PW_PROD === "1";

export default defineConfig({
	testDir: "./e2e",
	timeout: 90_000,
	expect: { timeout: 10_000 },
	fullyParallel: true,
	retries: process.env.CI ? 1 : 0,
	outputDir: "out/test-results",
	reporter: [
		["list"],
		["html", { outputFolder: "out/playwright-report", open: "never" }],
	],
	use: {
		baseURL: `http://localhost:${port}`,
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
	webServer: {
		command: prod
			? `pnpm build && pnpm exec next start -p ${port}`
			: `pnpm exec next dev -p ${port}`,
		url: `http://localhost:${port}/api/health`,
		// NEXT_PUBLIC_* is inlined at build time: the landing page is the DataArena variant.
		env: {
			NEXT_PUBLIC_AGENT_NAME: "DataArena",
			// Database-backed specs (pnpm e2e:full) point the server at a throwaway local DB.
			...(process.env.E2E_DATABASE_URL
				? {
						DATABASE_URL: process.env.E2E_DATABASE_URL,
						DATABASE_URL_POOLED: "",
						// the sites, contacts and other records not moved yet are still MongoDB's
						MONGO_URL:
							process.env.E2E_MONGO_URL ??
							"mongodb://127.0.0.1:27018/data-arena-e2e",
						ACCESS_TOKEN_SECRET: "e2e-only-secret-never-use-in-production-0000",
					}
				: {}),
		},
		reuseExistingServer: !process.env.CI,
		timeout: prod ? 300_000 : 120_000,
		ignoreHTTPSErrors: true,
		stdout: "ignore",
		stderr: "pipe",
	},
});
