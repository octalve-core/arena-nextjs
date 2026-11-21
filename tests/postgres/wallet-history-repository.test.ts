import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	db,
	insertUser,
	insertWallet,
	newId,
	resetDatabase,
} from "../support/postgres";
import {
	walletHistoryRepositoryContract,
	type HistoryWorld,
} from "../contracts/wallet-history-repository.contract";

// The wallet-history repository on PostgreSQL: the same cases as MongoDB's, then what only SQL adds or must refuse.
let repo: HistoryWorld["repo"];
let disconnectPrisma: () => Promise<void>;
let n = 0;

const world: HistoryWorld = {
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
	newTransaction: async (user, fields = {}) =>
		(
			await db.transaction.create({
				data: {
					id: newId(),
					userId: user,
					reference: `REF${++n}`,
					amount: 100,
					...fields,
				},
			})
		).id,
	newWallet: async (user, walletId) => {
		const wallet = await insertWallet({ userId: user, wallet_id: walletId });
		await db.user.update({
			where: { id: user },
			data: { walletId: wallet.id },
		});
	},
	backdate: async (id, createdAt) => {
		await db.walletHistory.update({
			where: { id: String(id) },
			data: { createdAt },
		});
	},
	count: () => db.walletHistory.count(),
};

beforeAll(async () => {
	process.env.DATA_STORE_CORE = "postgres";
	({ walletHistoryRepository: repo } =
		await import("@/server/repositories/wallet-history.repository"));
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
});
afterAll(async () => {
	delete process.env.DATA_STORE_CORE;
	await disconnectPrisma();
});
beforeEach(resetDatabase);

describe("walletHistoryRepository (real PostgreSQL)", () => {
	walletHistoryRepositoryContract(() => world);
});

describe("what PostgreSQL adds", () => {
	it("a sort the list does not offer is ignored, never passed on (no probing a column by sorting on it)", async () => {
		const user = await world.newUser();
		await repo.create({ user, amount: 1, item_id: "a" });
		await repo.create({ user, amount: 2, item_id: "b" });
		for (const sort of [
			"password",
			"-userId",
			"id; DROP TABLE wallet_histories",
			"constructor",
		]) {
			const { data, total } = await repo.pageOfHistory(
				{ domain: "live" },
				{ sort }
			);
			expect(total).toBe(2);
			expect(data).toHaveLength(2);
		}
		expect(await db.walletHistory.count()).toBe(2);
	});

	it("the page size is capped, and page and limit that are not numbers are the defaults", async () => {
		const user = await world.newUser();
		for (let i = 0; i < 12; i++) await repo.create({ user, amount: i });
		expect(
			(
				await repo.pageOfHistory(
					{ domain: "live" },
					{ limit: "abc", page: "xyz" }
				)
			).data
		).toHaveLength(10);
		expect(
			(await repo.pageOfHistory({ domain: "live" }, { limit: 1e9 })).data
		).toHaveLength(12);
		expect(
			(await repo.pageOfHistory({ domain: "live" }, { limit: -5 })).data.length
		).toBeGreaterThanOrEqual(1);
	});

	it("a search word is a plain word: % and _ and regex characters are letters, not patterns", async () => {
		const user = await world.newUser();
		await repo.create({ user, description: "50% off" });
		await repo.create({ user, description: "50x off" });
		const found = await repo.pageOfHistory(
			{ domain: "live", search: "50%" },
			{}
		);
		expect(found.data.map(d => d.description)).toEqual(["50% off"]);
		expect(
			(await repo.pageOfHistory({ domain: "live", search: ".*" }, {})).total
		).toBe(0);
		expect(
			(await repo.pageOfHistory({ domain: "live", search: "' OR 1=1 --" }, {}))
				.total
		).toBe(0);
	});

	it("an amount that is not a finite number is refused (PostgreSQL would store NaN in a numeric column)", async () => {
		const user = await world.newUser();
		for (const bad of [NaN, Infinity, "abc", {}])
			await expect(repo.create({ user, amount: bad })).rejects.toThrow(
				/finite number/
			);
		const made = await repo.create({ user, amount: 1 });
		await expect(repo.update(made._id, { balance: NaN })).rejects.toThrow(
			/finite number/
		);
		expect(await db.walletHistory.count()).toBe(1);
	});

	it("an entry for a person who does not exist is refused by the database", async () => {
		await expect(repo.create({ user: newId() })).rejects.toMatchObject({
			code: "P2003",
		});
		await expect(repo.create({ user: "nobody" })).rejects.toThrow(
			/must be an id/
		);
		expect(await db.walletHistory.count()).toBe(0);
	});

	it("money is exact, and fields the table does not have are dropped, as Mongoose dropped them", async () => {
		const user = await world.newUser();
		const made = await repo.create({
			user,
			amount: 0.1,
			balance: 0.3,
			nonsense: "x",
			__proto__: { polluted: 1 },
		});
		expect(made.amount).toBe(0.1);
		expect((made as any).nonsense).toBeUndefined();
		expect(({} as any).polluted).toBeUndefined();
	});

	it("inside a unit of work an entry made and then undone leaves nothing", async () => {
		const user = await world.newUser();
		const { inTransaction } = await import("@/server/lib/transaction");
		await expect(
			inTransaction(async () => {
				await repo.create({ user, item_id: "gone" });
				throw new Error("undo");
			})
		).rejects.toThrow("undo");
		expect(await db.walletHistory.count()).toBe(0);
	});

	it("an entry that points at a become-agent request (the other thing `transaction` can name) is shown with that", async () => {
		const user = await world.newUser();
		const request = await db.becomeAgent.create({
			data: {
				id: newId(),
				userId: user,
				businessName: "Acme",
				stateOfResidence: "Lagos",
				privilege: "reseller",
			},
		});
		await repo.create({
			user,
			transaction: request.id,
			transPath: "BecomeAgent",
			item_id: "upgrade",
		});
		const { data } = await repo.pageOfHistory({ domain: "live" }, {});
		expect(data[0].transaction).toMatchObject({ businessName: "Acme" });
	});
});
