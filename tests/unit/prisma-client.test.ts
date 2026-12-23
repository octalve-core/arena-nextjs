import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The pool's constructor is recorded, never opened: this file connects to nothing (the unit tests have no database).
const made: { config: any; options: any }[] = [];
vi.mock("@prisma/adapter-pg", () => ({
	PrismaPg: class {
		provider = "postgres";
		adapterName = "test-double";
		constructor(config: unknown, options: unknown) {
			made.push({ config, options });
		}
		async connect() {
			throw new Error("the unit tests never connect to a database");
		}
	},
}));

const SECRET = "p4ss-w0rd-secret";
const direct = `postgresql://app:${SECRET}@ep-1.neon.tech/arena?sslmode=require`;
const pooled = `postgresql://app:${SECRET}@ep-1-pooler.neon.tech/arena?sslmode=require`;
const names = ["DATABASE_URL", "DATABASE_URL_POOLED"] as const;
const saved: Record<string, string | undefined> = {};
const cache = globalThis as unknown as { __arenaPrisma?: unknown };

beforeEach(() => {
	for (const name of names) saved[name] = process.env[name];
	made.length = 0;
	cache.__arenaPrisma = undefined;
	vi.resetModules();
});
afterEach(() => {
	for (const name of names) {
		if (saved[name] === undefined) delete process.env[name];
		else process.env[name] = saved[name];
	}
	cache.__arenaPrisma = undefined;
	vi.restoreAllMocks();
});

describe("src/server/lib/prisma (the PostgreSQL client, ADR 0015)", () => {
	it("is lazy: importing it reads no variable and makes no client or pool", async () => {
		delete process.env.DATABASE_URL;
		delete process.env.DATABASE_URL_POOLED;
		const mod = await import("@/server/lib/prisma");
		expect(typeof mod.getPrisma).toBe("function");
		expect(made).toHaveLength(0);
		expect(cache.__arenaPrisma).toBeUndefined();
	});

	it("keeps ONE client per process, on globalThis (a hot reload gets the same one back)", async () => {
		process.env.DATABASE_URL = direct;
		delete process.env.DATABASE_URL_POOLED;
		const { getPrisma } = await import("@/server/lib/prisma");
		const first = getPrisma();
		expect(getPrisma()).toBe(first);
		expect(cache.__arenaPrisma).toBe(first);
		expect(made).toHaveLength(1);
		// a second copy of the module (what a hot reload makes) finds the first client on globalThis
		vi.resetModules();
		const again = await import("@/server/lib/prisma");
		expect(again.getPrisma()).toBe(first);
		expect(made).toHaveLength(1);
	});

	it("gives the running app the pooled address when it is set, the direct one otherwise", async () => {
		process.env.DATABASE_URL = direct;
		process.env.DATABASE_URL_POOLED = pooled;
		const first = await import("@/server/lib/prisma");
		first.getPrisma();
		expect(made[0].config.connectionString).toBe(pooled);

		cache.__arenaPrisma = undefined;
		process.env.DATABASE_URL_POOLED = "";
		first.getPrisma();
		expect(made[1].config.connectionString).toBe(direct);
	});

	it("waits up to 15 s to connect, and gives a transaction 15 s to start and 60 s to run", async () => {
		process.env.DATABASE_URL = direct;
		delete process.env.DATABASE_URL_POOLED;
		const { getPrisma, TRANSACTION_OPTIONS, CONNECT_TIMEOUT_MS } =
			await import("@/server/lib/prisma");
		expect(TRANSACTION_OPTIONS).toEqual({ maxWait: 15_000, timeout: 60_000 });
		expect(CONNECT_TIMEOUT_MS).toBe(15_000);
		const client: any = getPrisma();
		expect(made[0].config.connectionTimeoutMillis).toBe(15_000);
		// the client was given the options (Prisma keeps them in its engine config)
		expect(JSON.stringify(client._engineConfig?.transactionOptions)).toBe(
			JSON.stringify({ maxWait: 15_000, timeout: 60_000 })
		);
	});

	it("listens for pool errors, so a dropped idle connection cannot take the process down", async () => {
		process.env.DATABASE_URL = direct;
		const { getPrisma } = await import("@/server/lib/prisma");
		getPrisma();
		expect(typeof made[0].options.onPoolError).toBe("function");
		const out = vi.spyOn(console, "error").mockImplementation(() => {});
		process.env.LOG_LEVEL = "error";
		try {
			made[0].options.onPoolError(new Error("terminating connection"));
			expect(out).toHaveBeenCalledTimes(1);
			expect(String(out.mock.calls[0][0])).toContain("terminating connection");
		} finally {
			delete process.env.LOG_LEVEL;
		}
	});

	it("fails closed on an unusable address, without repeating it and without caching a client", async () => {
		const { getPrisma } = await import("@/server/lib/prisma");
		delete process.env.DATABASE_URL;
		delete process.env.DATABASE_URL_POOLED;
		expect(() => getPrisma()).toThrow("DATABASE_URL is not set.");
		process.env.DATABASE_URL = `mongodb://u:${SECRET}@127.0.0.1:27018/arena`;
		expect(() => getPrisma()).toThrow("must be a postgresql:// address");
		try {
			getPrisma();
		} catch (error) {
			expect((error as Error).message).not.toContain(SECRET);
		}
		process.env.DATABASE_URL = direct;
		process.env.DATABASE_URL_POOLED = pooled.replace("/arena?", "/staging?");
		expect(() => getPrisma()).toThrow("must name the same database");
		expect(cache.__arenaPrisma).toBeUndefined();
		expect(made).toHaveLength(0);
	});

	it("never writes an address to the console", async () => {
		process.env.DATABASE_URL = direct;
		process.env.DATABASE_URL_POOLED = pooled;
		const spies = (["log", "info", "warn", "error", "debug"] as const).map(m =>
			vi.spyOn(console, m).mockImplementation(() => {})
		);
		const { getPrisma } = await import("@/server/lib/prisma");
		const client = getPrisma();
		await expect(client.$queryRaw`SELECT 1`).rejects.toThrow();
		for (const spy of spies)
			for (const call of spy.mock.calls)
				expect(JSON.stringify(call)).not.toContain(SECRET);
	});

	it("hands a transaction to the work it is given (the seam stage 3's inTransaction will use)", async () => {
		process.env.DATABASE_URL = direct;
		const { getPrisma, pgTransaction } = await import("@/server/lib/prisma");
		const client = getPrisma();
		const spy = vi
			.spyOn(client, "$transaction")
			.mockImplementation(async (work: any) => work({ tx: true }));
		await expect(pgTransaction(async tx => tx)).resolves.toEqual({ tx: true });
		expect(spy).toHaveBeenCalledTimes(1);
	});

	it("disconnects and forgets the client", async () => {
		process.env.DATABASE_URL = direct;
		const { getPrisma, disconnectPrisma } = await import("@/server/lib/prisma");
		const client = getPrisma();
		const spy = vi.spyOn(client, "$disconnect").mockResolvedValue();
		await disconnectPrisma();
		expect(spy).toHaveBeenCalledTimes(1);
		expect(cache.__arenaPrisma).toBeUndefined();
		await disconnectPrisma(); // and again, with nothing to close
	});
});
