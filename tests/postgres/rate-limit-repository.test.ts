import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { db, resetDatabase } from "../support/postgres";

// The counters behind the code-guessing and code-mailing limits (ISS-0057, ISS-0058) on PostgreSQL: they are shared by
// every server process, so a limit is the limit however many processes there are.
let repo: typeof import("@/server/repositories/rate-limit.repository").rateLimitRepository;
let disconnectPrisma: () => Promise<void>;

beforeAll(async () => {
	({ rateLimitRepository: repo } =
		await import("@/server/repositories/rate-limit.repository"));
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
});
afterAll(async () => {
	await disconnectPrisma();
});
beforeEach(resetDatabase);

describe("rateLimitRepository (real PostgreSQL)", () => {
	it("counts hits in a window, per scope and key", async () => {
		expect(await repo.count("codes", "1.1.1.1")).toBe(0);
		expect(await repo.add("codes", "1.1.1.1", 60_000)).toBe(1);
		expect(await repo.add("codes", "1.1.1.1", 60_000)).toBe(2);
		expect(await repo.add("codes", "2.2.2.2", 60_000)).toBe(1);
		expect(await repo.add("other", "1.1.1.1", 60_000)).toBe(1);
		expect(await repo.count("codes", "1.1.1.1")).toBe(2);
	});

	it("twenty hits at the same moment are ALL counted, each seeing a different count", async () => {
		const seen = await Promise.all(
			Array.from({ length: 20 }, () => repo.add("codes", "ip", 60_000))
		);
		expect([...seen].sort((a, b) => a - b)).toEqual(
			Array.from({ length: 20 }, (_, i) => i + 1)
		);
		expect(await repo.count("codes", "ip")).toBe(20);
	});

	it("a window that has ended is forgotten: the next hit starts a new one", async () => {
		await repo.add("codes", "ip", 60_000);
		await repo.add("codes", "ip", 60_000);
		await db.rateLimit.updateMany({
			data: { resetAt: new Date(Date.now() - 1000) },
		});
		expect(await repo.count("codes", "ip")).toBe(0);
		expect(await repo.add("codes", "ip", 60_000)).toBe(1);
		const row = await db.rateLimit.findFirstOrThrow();
		expect(row.resetAt.getTime()).toBeGreaterThan(Date.now() + 50_000);
	});

	it("a hit inside the window does not extend it", async () => {
		await repo.add("codes", "ip", 60_000);
		const first = (await db.rateLimit.findFirstOrThrow()).resetAt.getTime();
		await new Promise(done => setTimeout(done, 30));
		await repo.add("codes", "ip", 60_000);
		expect((await db.rateLimit.findFirstOrThrow()).resetAt.getTime()).toBe(
			first
		);
	});

	it("clear forgets one key, clearScope forgets a scope and no other", async () => {
		await repo.add("a", "x", 60_000);
		await repo.add("a", "y", 60_000);
		await repo.add("b", "x", 60_000);
		await repo.clear("a", "x");
		expect(await repo.count("a", "x")).toBe(0);
		expect(await repo.count("a", "y")).toBe(1);
		await repo.clearScope("a");
		expect(await repo.count("a", "y")).toBe(0);
		expect(await repo.count("b", "x")).toBe(1);
	});

	it("a key is only text: nothing in it is part of the statement", async () => {
		const hostile = "'; DROP TABLE rate_limits; --";
		expect(await repo.add("codes", hostile, 60_000)).toBe(1);
		expect(await repo.count("codes", hostile)).toBe(1);
		expect(await db.rateLimit.count()).toBe(1);
	});
});

describe("the limits themselves", () => {
	it("ten wrong codes block the address, and a restarted process still knows (the count is not in memory)", async () => {
		const { wrongCodes } = await import("@/server/lib/code-limits");
		for (let i = 0; i < 10; i++) await wrongCodes.fail("9.9.9.9");
		expect(await wrongCodes.blocked("9.9.9.9")).toBe(true);
		expect(await wrongCodes.blocked("8.8.8.8")).toBe(false);

		// a second process: nothing of the first one's memory, the same database
		vi.resetModules();
		const other = await import("@/server/lib/code-limits");
		expect(await other.wrongCodes.blocked("9.9.9.9")).toBe(true);
		await other.resetCodeLimits();
		expect(await wrongCodes.blocked("9.9.9.9")).toBe(false);
	});

	it("five code e-mails to one mailbox block the sixth, whichever address asks", async () => {
		const { codesMailedTo } = await import("@/server/lib/code-limits");
		for (let i = 0; i < 5; i++) await codesMailedTo.fail("ada@example.test");
		expect(await codesMailedTo.blocked("ada@example.test")).toBe(true);
		expect(await codesMailedTo.blocked("bo@example.test")).toBe(false);
	});
});
