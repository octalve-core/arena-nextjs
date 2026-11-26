import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	db,
	insertUser,
	insertWallet,
	resetDatabase,
} from "../support/postgres";
import {
	walletRepositoryContract,
	type WalletWorld,
} from "../contracts/wallet-repository.contract";

// The wallet repository on PostgreSQL (ADR 0015, stage 3.3): the same cases as MongoDB's
// (tests/contracts/wallet-repository.contract.ts), then what only exact money and SQL can promise or must refuse.
let repo: WalletWorld["repo"];
let disconnectPrisma: () => Promise<void>;

const world: WalletWorld = {
	get repo() {
		return repo;
	},
	newUser: async () => (await insertUser()).id,
	seed: async (user, fields = {}) => {
		await insertWallet({ userId: user as string, ...fields });
	},
	stored: async user => {
		const row = await db.wallet.findUnique({
			where: { userId: user as string },
		});
		if (!row) return null;
		const out: Record<string, any> = { ...row, user: row.userId };
		for (const key of [
			"bonus",
			"referral",
			"commission",
			"available",
			"test_bonus",
			"test_referral",
			"test_commission",
			"test_available",
		] as const)
			out[key] = Number(row[key]);
		return out;
	},
	count: () => db.wallet.count(),
};

beforeAll(async () => {
	({ walletRepository: repo } =
		await import("@/server/repositories/wallet.repository"));
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
});
afterAll(async () => {
	await disconnectPrisma();
});
beforeEach(resetDatabase);

describe("walletRepository (real PostgreSQL)", () => {
	walletRepositoryContract(() => world);
});

describe("what PostgreSQL adds", () => {
	const start = async (fields: Record<string, number> = { available: 0 }) => {
		const user = (await insertUser()).id;
		await insertWallet({ userId: user, ...fields });
		return user;
	};
	const available = async (user: string) =>
		(
			await db.wallet.findUniqueOrThrow({ where: { userId: user } })
		).available.toString();

	it("money is exact: ten credits of 0.1 make exactly 1, and 0.1 + 0.2 is 0.3", async () => {
		const user = await start();
		for (let i = 0; i < 10; i++) await repo.credit(user, "live", 0.1);
		expect(await available(user)).toBe("1");
		await repo.credit(user, "live", 0.2);
		expect(await available(user)).toBe("1.2");
	});

	it("an amount is rounded to the two places the column holds, half away from zero", async () => {
		const user = await start();
		await repo.credit(user, "live", 10.005);
		expect(await available(user)).toBe("10.01");
		await repo.credit(user, "live", 0.004);
		expect(await available(user)).toBe("10.01");
	});

	it("a lookup value that is no id finds nobody and changes nobody (a bound parameter is never an operator, and the id is checked before it is bound)", async () => {
		const user = await start({ available: 1000 });
		for (const bad of [undefined, null, "", "not-an-id", {}, { $ne: "" }, 12]) {
			expect(await repo.findByUser(bad)).toBeNull();
			expect(await repo.findById(bad)).toBeNull();
			expect(await repo.debit(bad, "live", 1)).toBeNull();
			expect(await repo.credit(bad, "live", 1)).toBeNull();
			expect(await repo.sweepToAvailable(bad, "live", "bonus")).toEqual({
				wallet: null,
				moved: 0,
			});
			expect(await repo.remove(bad)).toBeNull();
			expect(await repo.setPin(bad, "x")).toBeNull();
			expect(await repo.clearPin(bad)).toBeNull();
		}
		expect(await available(user)).toBe("1000");
		expect(await db.wallet.count()).toBe(1);
	});

	it("an amount is rounded BEFORE the guard sees it: less than half a cent is nothing, so it can be taken from an empty wallet", async () => {
		const user = await start({ available: 0 });
		const taken = await repo.debit(user, "live", 0.004);
		expect(taken).not.toBeNull();
		expect(taken.available).toBe(0);
		expect(await repo.debit(user, "live", 0.01)).toBeNull(); // a whole cent is not there
	});

	it("refuses an amount that is not a finite number, and changes nothing", async () => {
		const user = await start({ available: 5 });
		for (const bad of [NaN, Infinity, -Infinity, "abc", undefined, null, {}]) {
			await expect(repo.credit(user, "live", bad as any)).rejects.toThrow(
				/finite number/
			);
			await expect(repo.debit(user, "live", bad as any)).rejects.toThrow(
				/finite number/
			);
		}
		expect(await available(user)).toBe("5");
	});

	it("text can never become part of a statement: an unknown pocket or domain is refused, and the table is untouched", async () => {
		const user = await start({ available: 5 });
		await expect(
			repo.take(
				user,
				"live",
				'available" = 0; DROP TABLE wallets; --' as any,
				1
			)
		).rejects.toThrow(/Unknown wallet pocket/);
		await expect(
			repo.sweepToAvailable(
				user,
				"live",
				"available; DROP TABLE wallets" as any
			)
		).rejects.toThrow(/Unknown wallet pocket/);
		expect(await db.wallet.count()).toBe(1);
		expect(await available(user)).toBe("5");
	});

	it("a wallet for a person who does not exist is refused by the database, not created", async () => {
		await expect(repo.create("a".repeat(24), "W-ORPHAN")).rejects.toMatchObject(
			{
				code: "P2003",
			}
		);
		expect(await db.wallet.count()).toBe(0);
	});

	it("20 concurrent debits of 100 from 1,000: exactly 10 succeed (the ADR 0014 guarantee, through the repository)", async () => {
		const user = await start({ available: 1000 });
		const results = await Promise.all(
			Array.from({ length: 20 }, () => repo.debit(user, "live", 100))
		);
		expect(results.filter(Boolean)).toHaveLength(10);
		expect(await available(user)).toBe("0");
	});

	it("inside inTransaction the repository uses the transaction: a failure after a debit gives the money back", async () => {
		const user = await start({ available: 100 });
		const { inTransaction } = await import("@/server/lib/transaction");
		await expect(
			inTransaction(async () => {
				await repo.debit(user, "live", 60);
				throw new Error("the purchase failed");
			})
		).rejects.toThrow("the purchase failed");
		expect(await available(user)).toBe("100");
		await inTransaction(async () => {
			await repo.debit(user, "live", 60);
		});
		expect(await available(user)).toBe("40");
	});

	it("updated_at moves on a raw balance change", async () => {
		const user = await start({ available: 10 });
		const before = (
			await db.wallet.findUniqueOrThrow({ where: { userId: user } })
		).updatedAt;
		await new Promise(r => setTimeout(r, 20));
		await repo.credit(user, "live", 1);
		const after = (
			await db.wallet.findUniqueOrThrow({ where: { userId: user } })
		).updatedAt;
		expect(after.getTime()).toBeGreaterThan(before.getTime());
	});
});

describe("what a hostile or careless amount cannot do", () => {
	it("taking a NEGATIVE amount is refused: it would give money and pass the guard (balance >= -50)", async () => {
		const user = await world.newUser();
		await world.seed(user, { available: 100 });
		await expect(repo.take(user, "live", "available", -50)).rejects.toThrow(
			"cannot be negative"
		);
		await expect(repo.debit(user, "live", -0.01)).rejects.toThrow(
			"cannot be negative"
		);
		expect((await world.stored(user))?.available).toBe(100);
	});

	it("taking nothing is allowed (a free product), and changes nothing", async () => {
		const user = await world.newUser();
		await world.seed(user, { available: 100 });
		expect((await repo.take(user, "live", "available", 0))?.available).toBe(
			100
		);
	});

	it("an amount the column cannot hold is refused in words before the database sees it", async () => {
		const user = await world.newUser();
		await world.seed(user, { available: 100 });
		for (const huge of [1e12, 1e15, -1e12, Number.MAX_SAFE_INTEGER])
			await expect(repo.credit(user, "live", huge)).rejects.toThrow(
				"larger than the system holds"
			);
		expect((await repo.credit(user, "live", 999_999_999_000))?.available).toBe(
			999_999_999_100
		);
	});
});
