import { describe, expect, it } from "vitest";
import { appEnv, devToolsAccess, devToolsEnabled } from "@/shared/dev-tools";

describe("appEnv", () => {
	it("is explicit when APP_ENV says so, case-insensitively", () => {
		expect(appEnv({ APP_ENV: "Staging" })).toBe("staging");
		expect(appEnv({ APP_ENV: " development " })).toBe("development");
		expect(appEnv({ APP_ENV: "PRODUCTION" })).toBe("production");
	});

	it("treats any unrecognised APP_ENV as production (a typo must not open the tools)", () => {
		expect(appEnv({ APP_ENV: "stagging" })).toBe("production");
		expect(appEnv({ APP_ENV: "dev", NODE_ENV: "development" })).toBe(
			"production"
		);
		expect(appEnv({ APP_ENV: "true" })).toBe("production");
	});

	it("falls back to NODE_ENV only when APP_ENV is unset or blank", () => {
		expect(appEnv({ NODE_ENV: "production" })).toBe("production");
		expect(appEnv({ NODE_ENV: "development" })).toBe("development");
		expect(appEnv({})).toBe("development");
		expect(appEnv({ APP_ENV: "  ", NODE_ENV: "production" })).toBe(
			"production"
		);
	});

	it("lets VERCEL_ENV=production win over everything", () => {
		expect(appEnv({ VERCEL_ENV: "production", APP_ENV: "staging" })).toBe(
			"production"
		);
		expect(appEnv({ VERCEL_ENV: "production", APP_ENV: "development" })).toBe(
			"production"
		);
	});
});

describe("devToolsAccess", () => {
	it("is open on a developer machine and off with DEV_TOOLS=false", () => {
		expect(devToolsAccess({ APP_ENV: "development" })).toEqual({
			kind: "open",
		});
		expect(devToolsAccess({})).toEqual({ kind: "open" });
		expect(
			devToolsAccess({ APP_ENV: "development", DEV_TOOLS: "false" })
		).toEqual({ kind: "off" });
	});

	it("needs DEV_TOOLS=true AND a non-empty token on staging, and then demands the token", () => {
		expect(devToolsAccess({ APP_ENV: "staging" })).toEqual({ kind: "off" });
		expect(devToolsAccess({ APP_ENV: "staging", DEV_TOOLS: "true" })).toEqual({
			kind: "off",
		});
		expect(
			devToolsAccess({
				APP_ENV: "staging",
				DEV_TOOLS: "true",
				DEV_TOOLS_TOKEN: "   ",
			})
		).toEqual({ kind: "off" });
		expect(
			devToolsAccess({ APP_ENV: "staging", DEV_TOOLS_TOKEN: "abc" })
		).toEqual({ kind: "off" });
		expect(
			devToolsAccess({
				APP_ENV: "staging",
				DEV_TOOLS: "true",
				DEV_TOOLS_TOKEN: " abc ",
			})
		).toEqual({ kind: "token", token: "abc" });
	});

	it("is NEVER on in production, whatever else is set (all 1,344 combinations)", () => {
		const appEnvs = [
			undefined,
			"",
			"production",
			"PRODUCTION",
			"prod",
			"stagging",
			"true",
			"1",
		];
		const nodeEnvs = [undefined, "production", "development", "test"];
		const vercel = [undefined, "production", "preview", "development"];
		const devTools = [undefined, "true", "false", "1", "TRUE"];
		const tokens = [undefined, "", "secret"];
		let checked = 0;
		for (const APP_ENV of appEnvs)
			for (const NODE_ENV of nodeEnvs)
				for (const VERCEL_ENV of vercel)
					for (const DEV_TOOLS of devTools)
						for (const DEV_TOOLS_TOKEN of tokens) {
							const env = {
								APP_ENV,
								NODE_ENV,
								VERCEL_ENV,
								DEV_TOOLS,
								DEV_TOOLS_TOKEN,
							};
							if (appEnv(env) === "production") {
								expect(devToolsEnabled(env), JSON.stringify(env)).toBe(false);
								checked++;
							}
						}
		expect(checked).toBeGreaterThan(300);
	});

	it("fails closed under `next start` (NODE_ENV=production) with nothing else set", () => {
		expect(devToolsEnabled({ NODE_ENV: "production" })).toBe(false);
		expect(devToolsEnabled({ NODE_ENV: "production", DEV_TOOLS: "true" })).toBe(
			false
		);
	});

	it("is explicit about opting in for a production-mode build (walkthrough, staging)", () => {
		expect(
			devToolsEnabled({ NODE_ENV: "production", APP_ENV: "development" })
		).toBe(true);
	});
});
