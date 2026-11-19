import { describe, expect, it } from "vitest";
import { preflight, readyToGoLive } from "@/server/lib/preflight";

// "Is this environment fit to take real money?" over the cases that matter. A good environment first, then each
// thing broken on its own.
const good = {
	NODE_ENV: "production",
	ACCESS_TOKEN_SECRET: "a".repeat(40),
	MONGO_URL: "mongodb+srv://u:p@cluster0.example.mongodb.net/arena",
	NEXT_PUBLIC_SITE_URL: "https://arena.example.com",
	DASHBOARD_ENDPOINT: "https://arena.example.com",
	BACKEND_ENDPOINT: "https://arena.example.com",
	PAYSTACK_KEY: "sk_live_x",
	TEMP_PAYSTACK_KEY: "sk_live_y",
	PROVIDER_API_KEY: "k",
	PROVIDER_API_ENDPOINT: "https://vtu.example.com",
	PROVIDER_API_NAME: "vtu",
	MAIL_USER: "a@example.com",
	MAIL_PASS: "pw",
	SETUP_TOKEN: "x".repeat(16),
	CLOUDINARY_NAME: "n",
	CLOUDINARY_KEY: "k",
	CLOUDINARY_SECRET: "s",
	TRUSTED_PROXY_HOPS: "1",
} as Record<string, string | undefined>;

const without = (...names: string[]) => {
	const env = { ...good };
	for (const n of names) delete env[n];
	return env;
};
const levelOf = (env: Record<string, string | undefined>, id: string) =>
	preflight(env).find(c => c.id === id)?.level;

describe("preflight", () => {
	it("passes a complete production environment with nothing to fix and nothing to read", () => {
		const checks = preflight(good);
		expect(checks.filter(c => c.level !== "ok")).toEqual([]);
		expect(readyToGoLive(checks)).toBe(true);
	});

	it("fails without a real signing secret (missing, a placeholder, or too short)", () => {
		for (const bad of [undefined, "", "change-me", "secret", "short-secret"])
			expect(levelOf({ ...good, ACCESS_TOKEN_SECRET: bad }, "secret")).toBe(
				"fail"
			);
	});

	it("fails on a database that is missing, malformed, or on this machine, and warns when it does not say replica set", () => {
		expect(levelOf(without("MONGO_URL"), "database")).toBe("fail");
		expect(levelOf({ ...good, MONGO_URL: "postgres://x" }, "database")).toBe(
			"fail"
		);
		expect(
			levelOf({ ...good, MONGO_URL: "mongodb://127.0.0.1:27018/x" }, "database")
		).toBe("fail");
		expect(
			levelOf({ ...good, MONGO_URL: "mongodb://db.example.com/x" }, "database")
		).toBe("warn");
		expect(
			levelOf(
				{ ...good, MONGO_URL: "mongodb://db.example.com/x?replicaSet=rs0" },
				"database"
			)
		).toBe("ok");
	});

	it("does not require PostgreSQL yet (ADR 0015): with no DATABASE_URL there is no PostgreSQL check at all", () => {
		expect(preflight(good).some(c => c.id === "postgres")).toBe(false);
		expect(
			preflight({ ...good, DATABASE_URL: "", DATABASE_URL_POOLED: "  " }).some(
				c => c.id === "postgres"
			)
		).toBe(false);
	});

	it("warns, never fails, on a usable PostgreSQL address (the app still runs on MongoDB), and says so", () => {
		const direct = "postgresql://u:p4ss@ep-1.neon.tech/arena?sslmode=require";
		const pooled =
			"postgresql://u:p4ss@ep-1-pooler.neon.tech/arena?sslmode=require";
		for (const env of [
			{ ...good, DATABASE_URL: direct },
			{ ...good, DATABASE_URL: direct, DATABASE_URL_POOLED: pooled },
		]) {
			const check = preflight(env).find(c => c.id === "postgres")!;
			expect(check.level).toBe("warn");
			expect(check.message).toContain("MongoDB");
			expect(readyToGoLive(preflight(env))).toBe(true);
		}
		// a pooled address alone is usable by the app, but the command line has no direct one
		const alone = preflight({ ...good, DATABASE_URL_POOLED: pooled }).find(
			c => c.id === "postgres"
		)!;
		expect(alone.level).toBe("warn");
		expect(alone.message).toContain("DATABASE_URL_POOLED is set without");
	});

	it("fails on a malformed PostgreSQL address, a MongoDB one in its place, or a pooled one for another database, without repeating it", () => {
		const direct = "postgresql://u:p4ss@ep-1.neon.tech/arena?sslmode=require";
		const cases = [
			{ DATABASE_URL: "not an address p4ss" },
			{ DATABASE_URL: "mongodb://u:p4ss@db.example.com/x" },
			{ DATABASE_URL: direct, DATABASE_URL_POOLED: "https://u:p4ss@h/arena" },
			{
				DATABASE_URL: direct,
				DATABASE_URL_POOLED:
					"postgresql://u:p4ss@ep-1-pooler.neon.tech/staging",
			},
		];
		for (const extra of cases) {
			const env = { ...good, ...extra };
			const check = preflight(env).find(c => c.id === "postgres")!;
			expect(check.level, JSON.stringify(Object.keys(extra))).toBe("fail");
			expect(check.message).toMatch(/DATABASE_URL/);
			expect(check.message).not.toContain("p4ss");
			expect(readyToGoLive(preflight(env))).toBe(false);
		}
	});

	it("fails when anything meant for development is on, and warns about the developer login", () => {
		expect(
			levelOf(
				{ ...good, APP_ENV: "development", DEV_TOOLS: "true" },
				"dev-tools"
			)
		).toBe("fail");
		expect(
			levelOf({ ...good, MAIL_TRANSPORT: "inbox" }, "mail-transport")
		).toBe("fail");
		expect(levelOf({ ...good, DEV_PASSWORD: "x" }, "developer-login")).toBe(
			"warn"
		);
	});

	it("wants https addresses that are not this machine", () => {
		expect(levelOf(without("NEXT_PUBLIC_SITE_URL"), "site-url")).toBe("fail");
		expect(
			levelOf(
				{ ...good, NEXT_PUBLIC_SITE_URL: "http://arena.example.com" },
				"site-url"
			)
		).toBe("fail");
		expect(
			levelOf(
				{ ...good, DASHBOARD_ENDPOINT: "http://localhost:3000" },
				"DASHBOARD_ENDPOINT"
			)
		).toBe("fail");
		expect(levelOf(without("BACKEND_ENDPOINT"), "BACKEND_ENDPOINT")).toBe(
			"fail"
		);
	});

	it("fails with no way to fund a wallet, and with a funding provider half set up", () => {
		expect(
			levelOf(without("PAYSTACK_KEY", "TEMP_PAYSTACK_KEY"), "funding")
		).toBe("fail");
		expect(levelOf({ ...good, MONNIFY_API_KEY: "k" }, "monnify")).toBe("fail");
		expect(
			levelOf({ ...good, FLUTTERWAVE_SECRET_KEY: "k" }, "flutterwave")
		).toBe("fail");
		const fine = {
			...good,
			MONNIFY_API_KEY: "k",
			MONNIFY_SECRET_KEY: "s",
			MONNIFY_CONTRACT_CODE: "c",
			MONNIFY_API_ENDPOINT: "https://api.monnify.com",
		};
		expect(levelOf(fine, "monnify")).toBeUndefined();
	});

	it("fails when Cebiz is set up without its webhook secret", () => {
		expect(levelOf({ ...good, CEBIZ_API_KEY: "k" }, "cebiz")).toBe("fail");
		expect(
			levelOf(
				{ ...good, CEBIZ_API_KEY: "k", CEBIZ_WEBHOOK_SECRET: "s" },
				"cebiz"
			)
		).toBeUndefined();
	});

	it("fails when nothing can be sold, or the provider is half set up", () => {
		expect(levelOf(without("PROVIDER_API_KEY"), "vtu")).toBe("fail");
		expect(levelOf(without("PROVIDER_API_ENDPOINT"), "vtu")).toBe("fail");
		// another provider on its own is enough to sell with
		expect(
			levelOf(
				{ ...without("PROVIDER_API_KEY"), HONOURWORLD_API_KEY: "k" },
				"vtu"
			)
		).toBe("ok");
	});

	it("fails without mail, and warns about the setup token, uploads, the proxy count and leftover REACT_APP_ names", () => {
		expect(levelOf(without("MAIL_PASS"), "mail")).toBe("fail");
		expect(levelOf(without("SETUP_TOKEN"), "setup")).toBe("warn");
		expect(levelOf({ ...good, SETUP_TOKEN: "short" }, "setup")).toBe("warn");
		expect(levelOf(without("CLOUDINARY_SECRET"), "uploads")).toBe("warn");
		expect(levelOf(without("TRUSTED_PROXY_HOPS"), "proxy")).toBe("warn");
		expect(levelOf({ ...good, REACT_APP_NAME: "x" }, "legacy-env")).toBe(
			"warn"
		);
		expect(readyToGoLive(preflight(without("SETUP_TOKEN")))).toBe(true);
	});

	it("never repeats a value in what it says", () => {
		const env = {
			...good,
			ACCESS_TOKEN_SECRET: "short-SECRETVALUE",
			MONGO_URL: "mongodb://user:PASSWORDVALUE@127.0.0.1/x",
			MAIL_PASS: undefined,
		};
		const said = preflight(env)
			.map(c => c.message)
			.join("\n");
		expect(said).not.toContain("SECRETVALUE");
		expect(said).not.toContain("PASSWORDVALUE");
	});
});
