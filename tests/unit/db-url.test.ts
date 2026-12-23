import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	directDatabaseUrl,
	runtimeDatabaseUrl,
	testDatabaseUrl,
} from "@/server/lib/db-url";

// Which database each part of the system talks to (ADR 0015, Neon). A wrong address is a data-loss risk (a test run
// against a real database, an app pointed at a different database from the one that was migrated), so every
// mistake is an error, and no error repeats an address, because an address holds a password.
const SECRET = "p4ss-w0rd-secret";
const direct = `postgresql://app:${SECRET}@ep-1.neon.tech/arena?sslmode=require`;
const pooled = `postgresql://app:${SECRET}@ep-1-pooler.neon.tech/arena?sslmode=require&pgbouncer=true`;

const messageOf = (fn: () => unknown) => {
	try {
		fn();
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error("expected it to throw");
};

describe("directDatabaseUrl (migrations, the command line, scripts)", () => {
	it("is DATABASE_URL, for postgres:// and postgresql:// alike", () => {
		expect(directDatabaseUrl({ DATABASE_URL: direct })).toBe(direct);
		expect(directDatabaseUrl({ DATABASE_URL: "postgres://u:p@h/db" })).toBe(
			"postgres://u:p@h/db"
		);
	});

	it("is an error when it is missing or blank", () => {
		expect(messageOf(() => directDatabaseUrl({}))).toBe(
			"DATABASE_URL is not set."
		);
		expect(messageOf(() => directDatabaseUrl({ DATABASE_URL: "   " }))).toBe(
			"DATABASE_URL is not set."
		);
	});

	it("refuses an address that is not PostgreSQL (a MongoDB address left in the variable, say)", () => {
		expect(
			messageOf(() =>
				directDatabaseUrl({
					DATABASE_URL: `mongodb://u:${SECRET}@127.0.0.1:27018/arena`,
				})
			)
		).toBe("DATABASE_URL must be a postgresql:// address.");
		expect(
			messageOf(() => directDatabaseUrl({ DATABASE_URL: "not an address" }))
		).toBe("DATABASE_URL must be a postgresql:// address.");
	});
});

describe("runtimeDatabaseUrl (the running app)", () => {
	it("is the direct address when there is no pooled one (a laptop, CI)", () => {
		expect(runtimeDatabaseUrl({ DATABASE_URL: direct })).toBe(direct);
		expect(
			runtimeDatabaseUrl({ DATABASE_URL: direct, DATABASE_URL_POOLED: "" })
		).toBe(direct);
		expect(
			runtimeDatabaseUrl({ DATABASE_URL: direct, DATABASE_URL_POOLED: "  " })
		).toBe(direct);
	});

	it("is the pooled address when it is set and names the same database", () => {
		expect(
			runtimeDatabaseUrl({ DATABASE_URL: direct, DATABASE_URL_POOLED: pooled })
		).toBe(pooled);
	});

	it("works with only the pooled address set (an app that never migrates)", () => {
		expect(runtimeDatabaseUrl({ DATABASE_URL_POOLED: pooled })).toBe(pooled);
	});

	it("refuses a pooled address for a different database from the direct one", () => {
		const other = pooled.replace("/arena?", "/staging?");
		expect(
			messageOf(() =>
				runtimeDatabaseUrl({ DATABASE_URL: direct, DATABASE_URL_POOLED: other })
			)
		).toBe("DATABASE_URL_POOLED and DATABASE_URL must name the same database.");
	});

	it("refuses a pooled address that is not PostgreSQL", () => {
		expect(
			messageOf(() =>
				runtimeDatabaseUrl({
					DATABASE_URL: direct,
					DATABASE_URL_POOLED: `https://u:${SECRET}@h/arena`,
				})
			)
		).toBe("DATABASE_URL_POOLED must be a postgresql:// address.");
	});

	it("is an error when nothing is set", () => {
		expect(messageOf(() => runtimeDatabaseUrl({}))).toBe(
			"DATABASE_URL is not set."
		);
	});

	it("never repeats an address in an error (an address holds a password)", () => {
		const messages = [
			messageOf(() =>
				runtimeDatabaseUrl({
					DATABASE_URL: direct,
					DATABASE_URL_POOLED: pooled.replace("/arena?", "/staging?"),
				})
			),
			messageOf(() =>
				runtimeDatabaseUrl({
					DATABASE_URL: direct,
					DATABASE_URL_POOLED: `ftp://u:${SECRET}@h/db`,
				})
			),
			messageOf(() =>
				directDatabaseUrl({ DATABASE_URL: `mongodb://u:${SECRET}@h/db` })
			),
		];
		for (const message of messages) expect(message).not.toContain(SECRET);
	});
});

describe("testDatabaseUrl (where tests run)", () => {
	it("is TEST_DATABASE_URL when its database name ends in _test", () => {
		const explicit = "postgresql://u:p@127.0.0.1:5432/arena_test";
		expect(testDatabaseUrl({ TEST_DATABASE_URL: explicit })).toBe(explicit);
	});

	it("refuses a TEST_DATABASE_URL whose database is not a test database", () => {
		expect(
			messageOf(() =>
				testDatabaseUrl({
					TEST_DATABASE_URL: `postgresql://u:${SECRET}@h/arena`,
					DATABASE_URL: direct,
				})
			)
		).toBe('TEST_DATABASE_URL must name a database ending in "_test".');
	});

	it("otherwise appends _test to DATABASE_URL's database, keeping host, credentials and options", () => {
		const url = new URL(testDatabaseUrl({ DATABASE_URL: direct }));
		expect(url.pathname).toBe("/arena_test");
		expect(url.hostname).toBe("ep-1.neon.tech");
		expect(url.username).toBe("app");
		expect(url.password).toBe(SECRET);
		expect(url.searchParams.get("sslmode")).toBe("require");
	});

	it("is idempotent: it is evaluated again in every worker, where DATABASE_URL was already rewritten", () => {
		const once = testDatabaseUrl({ DATABASE_URL: direct });
		expect(testDatabaseUrl({ DATABASE_URL: once })).toBe(once);
	});

	it("is an error when neither is set, or the address is not PostgreSQL", () => {
		expect(messageOf(() => testDatabaseUrl({}))).toBe(
			"Set DATABASE_URL (or TEST_DATABASE_URL)."
		);
		expect(
			messageOf(() => testDatabaseUrl({ DATABASE_URL: "mongodb://h/arena" }))
		).toBe("DATABASE_URL must be a postgresql:// address.");
		expect(
			messageOf(() =>
				testDatabaseUrl({ TEST_DATABASE_URL: "mongodb://h/arena_test" })
			)
		).toBe("TEST_DATABASE_URL must be a postgresql:// address.");
	});
});

describe("tests/support/db-env: a test process never reaches a hosted database", () => {
	const names = [
		"DATABASE_URL",
		"DATABASE_URL_POOLED",
		"TEST_DATABASE_URL",
	] as const;
	const saved: Record<string, string | undefined> = {};
	beforeEach(() => {
		for (const name of names) saved[name] = process.env[name];
		vi.resetModules();
	});
	afterEach(() => {
		for (const name of names) {
			if (saved[name] === undefined) delete process.env[name];
			else process.env[name] = saved[name];
		}
	});

	it("points DATABASE_URL at the test database and blanks the pooled address", async () => {
		process.env.DATABASE_URL = direct;
		process.env.DATABASE_URL_POOLED = pooled;
		delete process.env.TEST_DATABASE_URL;
		const env = await import("../support/db-env");
		expect(env.TEST_DATABASE_NAME).toBe("arena_test");
		expect(process.env.DATABASE_URL).toBe(env.TEST_DATABASE_URL);
		expect(new URL(process.env.DATABASE_URL!).pathname).toBe("/arena_test");
		expect(process.env.DATABASE_URL_POOLED).toBe("");
		// so the running-app rule now gives the test database, whatever was in the shell
		expect(runtimeDatabaseUrl()).toBe(env.TEST_DATABASE_URL);
		expect(env.serverDatabaseEnv()).toEqual({
			DATABASE_URL: env.TEST_DATABASE_URL,
			DATABASE_URL_POOLED: "",
		});
	});
});
