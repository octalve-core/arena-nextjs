import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, insertUser, newId, resetDatabase } from "../support/postgres";
import {
	transactionRepositoryContract,
	type TransactionWorld,
} from "../contracts/transaction-repository.contract";

// The transaction repository on PostgreSQL: the same cases as MongoDB's, then what only SQL adds or must refuse.
let repo: TransactionWorld["repo"];
let disconnectPrisma: () => Promise<void>;
let n = 0;

const world: TransactionWorld = {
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
	backdate: async (id, createdAt) => {
		await db.transaction.update({
			where: { id: String(id) },
			data: { createdAt },
		});
	},
	count: () => db.transaction.count(),
};

beforeAll(async () => {
	process.env.DATA_STORE_CORE = "postgres";
	({ transactionRepository: repo } =
		await import("@/server/repositories/transaction.repository"));
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
});
afterAll(async () => {
	delete process.env.DATA_STORE_CORE;
	await disconnectPrisma();
});
beforeEach(resetDatabase);

describe("transactionRepository (real PostgreSQL)", () => {
	transactionRepositoryContract(() => world);
});

describe("what PostgreSQL adds", () => {
	it("a person who is no id has no transactions, and a lookup by something that is no id finds nothing", async () => {
		const user = await world.newUser();
		await repo.create({ user, reference: "r", amount: 1 });
		for (const bad of ["nobody", "", {}, { $ne: "" }, 12]) {
			expect(
				(await repo.pageOf({ domain: "live", user: bad }, {}, true)).total
			).toBe(0);
			expect(await repo.findById(bad)).toBeNull();
			expect(await repo.totalSuccessfulAmount(bad)).toBe(0);
			expect(await repo.historyOfUser(bad)).toEqual([]);
			expect(await repo.changeIf(bad, { code: 200 }, { code: 1 })).toBeNull();
		}
	});

	it("a sort the list does not offer is ignored; the page size is capped", async () => {
		const user = await world.newUser();
		for (let i = 0; i < 3; i++)
			await repo.create({ user, reference: `r${i}`, amount: i });
		for (const sort of [
			"constructor",
			"-user",
			"__proto__",
			"id; DROP TABLE transactions",
		]) {
			const r = await repo.pageOf(
				{ domain: "live" },
				{ sort, limit: 1e9 },
				true
			);
			expect(r.total).toBe(3);
			expect(r.data).toHaveLength(3);
		}
		expect(await db.transaction.count()).toBe(3);
	});

	it("a search word is plain text: % _ and regex characters are letters", async () => {
		const user = await world.newUser();
		await repo.create({
			user,
			reference: "a",
			amount: 1,
			description: "50% off",
		});
		await repo.create({
			user,
			reference: "b",
			amount: 1,
			description: "50x off",
		});
		const found = await repo.pageOf(
			{ domain: "live", search: "50%" },
			{},
			true
		);
		expect(found.data.map(d => d.description)).toEqual(["50% off"]);
		expect(
			(await repo.pageOf({ domain: "live", search: ".*" }, {}, true)).total
		).toBe(0);
		expect(
			(await repo.pageOf({ domain: "live", networkLike: "%" }, {}, true)).total
		).toBe(0);
		const sales = await repo.periodTotals({
			networkLike: "%",
			typeLike: "_",
			categoryLike: "\\",
		});
		expect(sales.monthly).toEqual([]);
	});

	it("money must be a finite number, a code a whole number, a reference an id; unknown fields are dropped", async () => {
		const user = await world.newUser();
		for (const amount of [NaN, Infinity, "abc", {}])
			await expect(
				repo.create({ user, reference: "r", amount })
			).rejects.toThrow(/finite number/);
		await expect(
			repo.create({ user, reference: "r", amount: 1, code: 3.5 })
		).rejects.toThrow(/whole number/);
		await expect(
			repo.create({ user: "nobody", reference: "r", amount: 1 })
		).rejects.toThrow(/must be an id/);
		await expect(
			repo.create({ user: newId(), reference: "r", amount: 1 })
		).rejects.toMatchObject({ code: "P2003" });
		const made = await repo.create({
			user,
			reference: "r",
			amount: 1,
			nonsense: "x",
			id: "forced",
			_id: "forced",
		});
		expect((made as any).nonsense).toBeUndefined();
		expect(made._id).toMatch(/^[0-9a-f]{24}$/);
	});

	it("a claim inside a unit of work is undone with it", async () => {
		const user = await world.newUser();
		const made = await repo.create({
			user,
			reference: "r",
			amount: 1,
			code: 400,
		});
		const { inTransaction } = await import("@/server/lib/transaction");
		await expect(
			inTransaction(async () => {
				expect(
					await repo.changeIf(made._id, { code: 400 }, { code: 200 })
				).not.toBeNull();
				throw new Error("undo");
			})
		).rejects.toThrow("undo");
		expect((await repo.findById(made._id)).code).toBe(400);
	});

	it("a claim waits for the row, then finds it changed: a second claimant inside a unit of work gets nothing", async () => {
		const user = await world.newUser();
		const made = await repo.create({
			user,
			reference: "r",
			amount: 1,
			code: 400,
		});
		const { inTransaction } = await import("@/server/lib/transaction");
		const first = inTransaction(async () => {
			const claimed = await repo.changeIf(
				made._id,
				{ code: 400 },
				{ code: 200 }
			);
			await new Promise(r => setTimeout(r, 300)); // holds the row while the other one asks
			return claimed;
		});
		await new Promise(r => setTimeout(r, 50));
		const second = await inTransaction(async () =>
			repo.changeIf(made._id, { code: 400 }, { code: 300 })
		);
		expect(await first).not.toBeNull();
		expect(second).toBeNull();
		expect((await repo.findById(made._id)).code).toBe(200);
	});
});
