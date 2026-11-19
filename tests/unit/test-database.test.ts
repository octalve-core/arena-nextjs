import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	isLocalHost,
	localTestDatabaseUrl,
	resolveTestDatabase,
} from "../support/test-database";

// The guard every PostgreSQL test passes through (ADR 0015, "Tests never reach a hosted database"): a test empties
// its tables, so a mistake here is somebody's data. Every refusal is an error, none repeats an address.
const SECRET = "p4ss-w0rd-secret";

const messageOf = (fn: () => unknown) => {
	try {
		fn();
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error("expected it to throw");
};

describe("resolveTestDatabase", () => {
	it("is the local compose database when nothing is set", () => {
		const db = resolveTestDatabase({});
		expect(db.name).toBe("arena_test");
		expect(db.url).toBe("postgresql://arena:arena@127.0.0.1:5433/arena_test");
	});

	it("follows ARENA_PG_PORT (the compose port override) for that default", () => {
		expect(resolveTestDatabase({ ARENA_PG_PORT: "5435" }).url).toBe(
			"postgresql://arena:arena@127.0.0.1:5435/arena_test"
		);
		expect(localTestDatabaseUrl({ ARENA_PG_PORT: " " })).toContain(":5433/");
		expect(
			messageOf(() => localTestDatabaseUrl({ ARENA_PG_PORT: "x/y" }))
		).toBe("ARENA_PG_PORT must be a port number.");
	});

	it("uses TEST_DATABASE_URL when it names a _test database on this machine", () => {
		const url = `postgresql://u:${SECRET}@localhost:5432/shop_test`;
		expect(resolveTestDatabase({ TEST_DATABASE_URL: url })).toEqual({
			url,
			name: "shop_test",
		});
		expect(
			resolveTestDatabase({
				TEST_DATABASE_URL: "postgres://u:p@[::1]:5432/x_test",
			}).name
		).toBe("x_test");
	});

	it("refuses a database whose name does not end in _test", () => {
		for (const name of ["arena", "postgres", "arena_test_backup", "test"]) {
			expect(
				messageOf(() =>
					resolveTestDatabase({
						TEST_DATABASE_URL: `postgresql://u:${SECRET}@127.0.0.1:5432/${name}`,
					})
				)
			).toBe('TEST_DATABASE_URL must name a database ending in "_test".');
		}
	});

	it("refuses hosted-looking hosts, even for a _test database", () => {
		const hosted = [
			"ep-cool-fog-123456.eu-central-1.aws.neon.tech",
			"ep-cool-fog-123456-pooler.eu-central-1.aws.neon.tech",
			"db.abcdefgh.supabase.co",
			"mydb.abc123.us-east-1.rds.amazonaws.com",
			"arena.postgres.database.azure.com",
			"dpg-abc123.oregon-postgres.render.com",
			"10.0.0.5",
			"db.internal.example",
			"127.0.0.1.neon.tech", // starts like loopback, is not
			"localhost.example.com",
		];
		for (const host of hosted) {
			const message = messageOf(() =>
				resolveTestDatabase({
					TEST_DATABASE_URL: `postgresql://app:${SECRET}@${host}/arena_test?sslmode=require`,
				})
			);
			expect(message).toBe(
				"TEST_DATABASE_URL must point at this machine (localhost or 127.0.0.1): tests never run against a hosted database."
			);
			expect(message).not.toContain(SECRET);
			expect(message).not.toContain(host);
		}
	});

	it("is not fooled by credentials that look local (the host is what follows the @)", () => {
		expect(
			messageOf(() =>
				resolveTestDatabase({
					TEST_DATABASE_URL: `postgresql://localhost:5432@ep-1.neon.tech/arena_test`,
				})
			)
		).toContain("this machine");
		expect(
			messageOf(() =>
				resolveTestDatabase({
					TEST_DATABASE_URL: `postgresql://127.0.0.1:x@ep-1.neon.tech:5432/arena_test`,
				})
			)
		).toContain("this machine");
	});

	it("ignores DATABASE_URL and DATABASE_URL_POOLED: a hosted development database is never the test database", () => {
		const env = {
			DATABASE_URL: `postgresql://app:${SECRET}@ep-1.neon.tech/arena?sslmode=require`,
			DATABASE_URL_POOLED: `postgresql://app:${SECRET}@ep-1-pooler.neon.tech/arena?sslmode=require`,
		};
		const db = resolveTestDatabase(env);
		expect(db.url).toBe("postgresql://arena:arena@127.0.0.1:5433/arena_test");
		// and not even "DATABASE_URL plus _test" (what the connection-string module would do on its own)
		expect(db.url).not.toContain("neon.tech");
		// a hosted TEST_DATABASE_URL is still refused whatever else is set
		expect(
			messageOf(() =>
				resolveTestDatabase({ ...env, TEST_DATABASE_URL: env.DATABASE_URL })
			)
		).toContain("_test");
	});

	it("refuses an address that is not PostgreSQL, and a name that could not be put safely into CREATE DATABASE", () => {
		expect(
			messageOf(() =>
				resolveTestDatabase({
					TEST_DATABASE_URL: "mongodb://127.0.0.1:27018/arena_test",
				})
			)
		).toBe("TEST_DATABASE_URL must be a postgresql:// address.");
		expect(
			messageOf(() =>
				resolveTestDatabase({
					TEST_DATABASE_URL: `postgresql://u:p@127.0.0.1:5432/${encodeURIComponent('x";drop database a;--_test')}`,
				})
			)
		).toContain("_test");
	});

	it("treats a blank TEST_DATABASE_URL as not set", () => {
		expect(resolveTestDatabase({ TEST_DATABASE_URL: "  " }).name).toBe(
			"arena_test"
		);
	});
});

describe("isLocalHost", () => {
	it("is true for this machine only", () => {
		for (const host of [
			"localhost",
			"LOCALHOST",
			"127.0.0.1",
			"127.1.2.3",
			"::1",
			"[::1]",
			"host.docker.internal",
		])
			expect(isLocalHost(host)).toBe(true);
		for (const host of [
			"",
			"0.0.0.0",
			"10.0.0.1",
			"192.168.1.5",
			"example.com",
			"localhost.example.com",
			"127.0.0.1.example.com",
			"1270.0.0.1",
		])
			expect(isLocalHost(host)).toBe(false);
	});
});

describe("tests/support/db-env: a test process never reaches a hosted database", () => {
	const names = [
		"DATABASE_URL",
		"DATABASE_URL_POOLED",
		"TEST_DATABASE_URL",
		"ARENA_PG_PORT",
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

	it("blanks the pooled address and points DATABASE_URL at the local test database, whatever the shell held", async () => {
		process.env.DATABASE_URL = `postgresql://app:${SECRET}@ep-1.neon.tech/arena?sslmode=require`;
		process.env.DATABASE_URL_POOLED = `postgresql://app:${SECRET}@ep-1-pooler.neon.tech/arena`;
		delete process.env.TEST_DATABASE_URL;
		delete process.env.ARENA_PG_PORT;
		const env = await import("../support/db-env");
		expect(env.TEST_DATABASE_NAME).toBe("arena_test");
		expect(process.env.DATABASE_URL).toBe(env.TEST_DATABASE_URL);
		expect(new URL(process.env.DATABASE_URL!).hostname).toBe("127.0.0.1");
		expect(process.env.DATABASE_URL_POOLED).toBe("");
		// so the running-app rule now gives the test database, whatever was in the shell
		const { runtimeDatabaseUrl } = await import("@/server/lib/db-url");
		expect(runtimeDatabaseUrl()).toBe(env.TEST_DATABASE_URL);
		expect(env.serverDatabaseEnv()).toEqual({
			DATABASE_URL: env.TEST_DATABASE_URL,
			DATABASE_URL_POOLED: "",
		});
	});

	it("refuses to load at all when TEST_DATABASE_URL is hosted or is not a _test database", async () => {
		process.env.TEST_DATABASE_URL = `postgresql://app:${SECRET}@ep-1.neon.tech/arena_test`;
		await expect(import("../support/db-env")).rejects.toThrow("this machine");
		vi.resetModules();
		process.env.TEST_DATABASE_URL = `postgresql://u:${SECRET}@127.0.0.1:5432/arena`;
		await expect(import("../support/db-env")).rejects.toThrow("_test");
		// and it did not touch DATABASE_URL on the way out
		expect(process.env.DATABASE_URL_POOLED).not.toBe("");
	});
});
