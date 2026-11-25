import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, insertUser, newId, resetDatabase } from "../support/postgres";
import {
	pendingHistoryRepositoryContract,
	type PendingWorld,
} from "../contracts/pending-history-repository.contract";

// The pending-history repository on PostgreSQL: the same cases as MongoDB's, then what only SQL adds or must refuse.
let repo: PendingWorld["repo"];
let disconnectPrisma: () => Promise<void>;
let n = 0;

const world: PendingWorld = {
	get repo() {
		return repo;
	},
	newUser: async (overrides = {}) =>
		(
			await insertUser({
				bvn: `22222222222${++n}`,
				password: "$2a$secret",
				token: "CODE-123",
				...overrides,
			})
		).id,
	newHistory: async (user, fields = {}) =>
		(
			await db.walletHistory.create({
				data: { id: newId(), userId: user, ...fields },
			})
		).id,
	backdate: async (id, createdAt) => {
		await db.pendingHistory.update({
			where: { id: String(id) },
			data: { createdAt },
		});
	},
	count: () => db.pendingHistory.count(),
};

beforeAll(async () => {
	process.env.DATA_STORE_CORE = "postgres";
	({ pendingHistoryRepository: repo } =
		await import("@/server/repositories/pending-history.repository"));
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
});
afterAll(async () => {
	delete process.env.DATA_STORE_CORE;
	await disconnectPrisma();
});
beforeEach(resetDatabase);

describe("pendingHistoryRepository (real PostgreSQL)", () => {
	pendingHistoryRepositoryContract(() => world);
});

describe("what PostgreSQL adds", () => {
	it("a reference that is not text or a number is not a reference: an object finds nothing, it never acts as an operator", async () => {
		const user = await world.newUser();
		await repo.create({ user, data: { reference: "R1", transfer_code: "T1" } });
		for (const bad of [{ $ne: "" }, {}, [], null, undefined, true]) {
			expect(await repo.findByEitherReference(bad as any)).toBeNull();
			expect(await repo.findByNestedReference(bad)).toBeNull();
			expect(await repo.findByTransferCode(bad as any)).toBeNull();
			expect(await repo.findByMonnifyReference(bad)).toBeNull();
			expect(await repo.findByFlutterwaveRef(bad)).toBeNull();
			expect(
				await repo.updateOpenCardPayment(bad, user, { statusText: "x" })
			).toBeNull();
		}
		expect(await repo.findByFundingKey({ $ne: "" } as any)).toBeNull();
		expect((await repo.findByEitherReference("R1")).data.reference).toBe("R1");
	});

	it("a search word is plain text, and an unknown sort is ignored", async () => {
		const ada = await world.newUser({ firstName: "50%Ada" });
		const lookalike = await world.newUser({ firstName: "50xBob" });
		const other = await world.newUser();
		await repo.create({
			user: lookalike,
			data: {},
			type: "transfer",
			action: "pending",
			amount: 3,
		});
		await repo.create({
			user: ada,
			data: {},
			type: "transfer",
			action: "pending",
			amount: 1,
		});
		await repo.create({
			user: other,
			data: {},
			type: "transfer",
			action: "pending",
			amount: 2,
		});
		const page = (search: string, query: any = {}) =>
			repo.pageAwaitingApproval(
				{ domain: "live", type: "transfer", search },
				query
			);
		expect((await page("50%")).total).toBe(1); // not "50xBob" too
		expect((await page("50")).total).toBe(2);
		expect((await page(".*")).total).toBe(0);
		expect((await page("' OR 1=1 --")).total).toBe(0);
		for (const sort of [
			"constructor",
			"-user",
			"data",
			"id; DROP TABLE pending_histories",
		])
			expect((await page("", { sort, limit: 1e9 })).total).toBe(3);
		expect(await db.pendingHistory.count()).toBe(3);
	});

	it("an amount must be a finite number; a reference to a person must be an id and a person who exists", async () => {
		const user = await world.newUser();
		await expect(repo.create({ user, data: {}, amount: NaN })).rejects.toThrow(
			/finite number/
		);
		await expect(repo.create({ user: "nobody", data: {} })).rejects.toThrow(
			/must be an id/
		);
		await expect(
			repo.create({ user: newId(), data: {} })
		).rejects.toMatchObject({ code: "P2003" });
		await expect(
			repo.create({ user, data: {}, wallet: newId() })
		).rejects.toMatchObject({ code: "P2003" });
		expect(await db.pendingHistory.count()).toBe(0);
	});

	it("records survive the removal of the entry they pointed at (the reference is cleared), as a dangling id did", async () => {
		const user = await world.newUser();
		const entry = await world.newHistory(user);
		const made = await repo.create({ user, data: {}, wallet: entry });
		await db.walletHistory.delete({ where: { id: entry } });
		expect((await repo.findById(made._id)).wallet ?? null).toBeNull();
	});

	it("a funding recorded with its wallet entry in one unit of work, then undone, leaves neither (the duplicate path)", async () => {
		const user = await world.newUser();
		const { inTransaction } = await import("@/server/lib/transaction");
		const { isDuplicateFundingKey } =
			await import("@/server/repositories/pending-history.repository");
		await repo.create({ user, data: {}, fundingKey: "paystack:DUP" });
		const outcome = await inTransaction(async () => {
			await db.$queryRaw`SELECT 1`; // (the client outside the unit; irrelevant to it)
			return repo.create({ user, data: {}, fundingKey: "paystack:DUP" });
		}).catch(e => e);
		expect(isDuplicateFundingKey(outcome)).toBe(true);
		expect(await db.pendingHistory.count()).toBe(1);
	});

	it("a decision made inside a unit of work is undone with it", async () => {
		const user = await world.newUser();
		const made = await repo.create({ user, data: {}, action: "pending" });
		const { inTransaction } = await import("@/server/lib/transaction");
		await expect(
			inTransaction(async () => {
				expect(await repo.decide(made._id, "approved")).not.toBeNull();
				throw new Error("undo");
			})
		).rejects.toThrow("undo");
		expect((await repo.findById(made._id)).action).toBe("pending");
	});

	it("a second decision waits for the first, then finds it decided (no double approval)", async () => {
		const user = await world.newUser();
		const made = await repo.create({ user, data: {}, action: "pending" });
		const { inTransaction } = await import("@/server/lib/transaction");
		const first = inTransaction(async () => {
			const won = await repo.decide(made._id, "approved");
			await new Promise(r => setTimeout(r, 300));
			return won;
		});
		await new Promise(r => setTimeout(r, 50));
		const second = await inTransaction(async () =>
			repo.decide(made._id, "declined")
		);
		expect(await first).not.toBeNull();
		expect(second).toBeNull();
		expect((await repo.findById(made._id)).action).toBe("approved");
	});
});
