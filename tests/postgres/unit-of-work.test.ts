// `inTransaction` on PostgreSQL (ADR 0015, stage 3.3): the unit of work the money flows run inside. The same promises
// as the MongoDB one (ADR 0014, tests/integration/unit-of-work.test.ts), checked on the real tables: everything a unit
// writes is kept together or not at all, a nested one joins, concurrent ones do not see each other's transaction, and
// a unit that loses to another one (a deadlock) goes again.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	db,
	insertUser,
	insertWallet,
	newId,
	resetDatabase,
} from "../support/postgres";

let inTransaction: typeof import("@/server/lib/transaction").inTransaction;
let currentTransaction: typeof import("@/server/lib/transaction").currentTransaction;
let inSession: typeof import("@/server/lib/transaction").inSession;
let POSTGRES_ATTEMPTS: number;
let exec: typeof import("@/server/repositories/postgres/exec").exec;
let coreStore: typeof import("@/server/lib/data-store").coreStore;
let disconnectPrisma: typeof import("@/server/lib/prisma").disconnectPrisma;

beforeAll(async () => {
	process.env.DATA_STORE_CORE = "postgres";
	({ inTransaction, currentTransaction, inSession, POSTGRES_ATTEMPTS } =
		await import("@/server/lib/transaction"));
	({ exec } = await import("@/server/repositories/postgres/exec"));
	({ coreStore } = await import("@/server/lib/data-store"));
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
});
afterAll(async () => {
	delete process.env.DATA_STORE_CORE;
	await disconnectPrisma();
});
beforeEach(resetDatabase);

const balance = async (userId: string) =>
	Number((await db.wallet.findUniqueOrThrow({ where: { userId } })).available);
const give = (userId: string, amount: number) =>
	(exec() as any).wallet.update({
		where: { userId },
		data: { available: { increment: amount } },
	});
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

describe("the store switch", () => {
	it("is postgres here, and anything it does not know is an error", () => {
		expect(coreStore()).toBe("postgres");
		process.env.DATA_STORE_CORE = "postgre";
		expect(() => coreStore()).toThrow(/must be "mongo" or "postgres"/);
		process.env.DATA_STORE_CORE = "postgres";
	});
});

describe("inTransaction on PostgreSQL", () => {
	it("keeps what the work wrote, and returns what it returned", async () => {
		const w = await insertWallet();
		const out = await inTransaction(async () => {
			await give(w.userId!, 100);
			await give(w.userId!, 50);
			return "done";
		});
		expect(out).toBe("done");
		expect(await balance(w.userId!)).toBe(150);
	});

	it("an error after the first write undoes every write, and is rethrown as it was", async () => {
		const w = await insertWallet();
		const boom = new Error("boom");
		await expect(
			inTransaction(async () => {
				await give(w.userId!, 100);
				await db.user
					.create({ data: { id: "not-an-id" } as any })
					.catch(() => {});
				throw boom;
			})
		).rejects.toBe(boom);
		expect(await balance(w.userId!)).toBe(0);
	});

	it("a database error inside undoes the writes before it", async () => {
		const w = await insertWallet();
		await expect(
			inTransaction(async () => {
				await give(w.userId!, 100);
				// An orphan reference: the foreign key refuses it (P2003).
				await (exec() as any).wallet.create({
					data: { id: newId(), wallet_id: "X1", userId: newId() },
				});
			})
		).rejects.toMatchObject({ code: "P2003" });
		expect(await balance(w.userId!)).toBe(0);
	});

	it("a unit of work inside another joins it: the inner one failing undoes the outer one's earlier write too", async () => {
		const w = await insertWallet();
		await expect(
			inTransaction(async () => {
				await give(w.userId!, 100);
				await inTransaction(async () => {
					await give(w.userId!, 10);
					throw new Error("inner");
				});
			})
		).rejects.toThrow("inner");
		expect(await balance(w.userId!)).toBe(0);
	});

	it("an inner unit that succeeds is kept only if the outer one is", async () => {
		const w = await insertWallet();
		await inTransaction(async () => {
			await inTransaction(() => give(w.userId!, 10));
			await give(w.userId!, 5);
		});
		expect(await balance(w.userId!)).toBe(15);
	});

	it("nothing is visible to others until it commits", async () => {
		const w = await insertWallet();
		let seenInside = -1;
		await inTransaction(async () => {
			await give(w.userId!, 100);
			seenInside = await balance(w.userId!); // through the plain client: another connection
		});
		expect(seenInside).toBe(0);
		expect(await balance(w.userId!)).toBe(100);
	});

	it("outside a unit of work exec() is the plain client, inside it is the transaction's", async () => {
		const plain = exec();
		expect(currentTransaction()).toBeUndefined();
		await inTransaction(async () => {
			const tx = currentTransaction();
			expect(tx).toBeDefined();
			expect(Object.is(exec(), tx)).toBe(true);
			expect(Object.is(exec(), plain)).toBe(false);
		});
		expect(exec()).toBe(plain);
		expect(currentTransaction()).toBeUndefined();
	});

	it("gives a Mongoose repository no session: it cannot half-join a PostgreSQL unit", async () => {
		await inTransaction(async () => {
			expect(inSession({ new: true })).toEqual({ new: true });
		});
	});

	it("concurrent units each see their own transaction (the AsyncLocalStorage does not leak)", async () => {
		const a = await insertWallet();
		const b = await insertWallet();
		const seen: unknown[] = [];
		await Promise.all(
			[a, b].map(w =>
				inTransaction(async () => {
					await give(w.userId!, 10);
					await sleep(30);
					seen.push(currentTransaction());
					await give(w.userId!, 10);
				})
			)
		);
		expect(seen).toHaveLength(2);
		expect(Object.is(seen[0], seen[1])).toBe(false);
		expect(await balance(a.userId!)).toBe(20);
		expect(await balance(b.userId!)).toBe(20);
	});

	it("20 units that each take 100 from 1,000 with a guarded update: exactly 10 get it (the guarantee holds through inTransaction)", async () => {
		const w = await insertWallet({ available: 1000 });
		const results = await Promise.all(
			Array.from({ length: 20 }, () =>
				inTransaction(async () => {
					const rows = await (exec() as any).$queryRaw`
						UPDATE wallets SET available = available - 100::numeric, updated_at = now()
						WHERE user_id = ${w.userId} AND available >= 100::numeric
						RETURNING available`;
					return rows.length === 1;
				})
			)
		);
		expect(results.filter(Boolean)).toHaveLength(10);
		expect(await balance(w.userId!)).toBe(0);
	});
});

describe("a unit of work that loses to another goes again", () => {
	/** Two units lock the same two wallets in opposite order: PostgreSQL detects the deadlock and aborts one. */
	const deadlock = async () => {
		const a = await insertWallet();
		const b = await insertWallet();
		let attempts = 0;
		const lock = (userId: string) =>
			(exec() as any)
				.$queryRaw`SELECT id FROM wallets WHERE user_id = ${userId} FOR UPDATE`;
		const unit = (first: typeof a, second: typeof a) =>
			inTransaction(async () => {
				attempts++;
				await lock(first.userId!);
				await sleep(150); // both hold their first lock before asking for the second
				await lock(second.userId!);
				await give(first.userId!, 1);
				await give(second.userId!, 1);
			});
		const outcomes = await Promise.allSettled([unit(a, b), unit(b, a)]);
		return { a, b, attempts: () => attempts, outcomes };
	};

	it("both finish, the loser having been run again, and both writes of each are kept", async () => {
		const { a, b, attempts, outcomes } = await deadlock();
		expect(outcomes.map(o => o.status)).toEqual(["fulfilled", "fulfilled"]);
		expect(attempts()).toBeGreaterThanOrEqual(3); // two units, and at least one run again
		expect(await balance(a.userId!)).toBe(2);
		expect(await balance(b.userId!)).toBe(2);
	}, 20_000);

	it("an error that is not a conflict is not tried again", async () => {
		const w = await insertWallet();
		let attempts = 0;
		await expect(
			inTransaction(async () => {
				attempts++;
				await (exec() as any).wallet.create({
					data: { id: newId(), wallet_id: "dup", userId: w.userId },
				}); // the person already has a wallet: unique violation
			})
		).rejects.toMatchObject({ code: "P2002" });
		expect(attempts).toBe(1);
	});

	it("gives up after POSTGRES_ATTEMPTS and throws the conflict", async () => {
		let attempts = 0;
		const conflict = Object.assign(new Error("write conflict"), {
			code: "P2034",
		});
		await expect(
			inTransaction(async () => {
				attempts++;
				throw conflict;
			})
		).rejects.toBe(conflict);
		expect(attempts).toBe(POSTGRES_ATTEMPTS);
	});

	it("a write conflict on the first try that works on the second leaves exactly one set of writes", async () => {
		const w = await insertWallet();
		let attempts = 0;
		await inTransaction(async () => {
			attempts++;
			await give(w.userId!, 100);
			if (attempts === 1)
				throw Object.assign(new Error("write conflict"), { code: "P2034" });
		});
		expect(attempts).toBe(2);
		expect(await balance(w.userId!)).toBe(100); // the first attempt's write was rolled back, not kept
	});
});

describe("insertUser stays the test helper's", () => {
	it("a person and a wallet can be made", async () => {
		const u = await insertUser();
		expect(u.id).toMatch(/^[0-9a-f]{24}$/);
	});
});
