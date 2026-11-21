// What the wallet-history repository must do on whichever database answers (ADR 0015, rule 2). Run by
// tests/integration/wallet-history-repository.test.ts (MongoDB) and tests/postgres/wallet-history-repository.test.ts
// (PostgreSQL).
import { describe, expect, it } from "vitest";
import type { WalletHistoryRepository } from "@/server/repositories/wallet-history.repository";

export interface HistoryWorld {
	repo: WalletHistoryRepository;
	/** A person who exists, with a password hash, a code and a BVN (which must never come back in a list). */
	newUser(overrides?: Record<string, any>): Promise<string>;
	/** A transaction of that person. */
	newTransaction(user: string, fields?: Record<string, any>): Promise<string>;
	/** A wallet for that person, and the person's `wallet` pointing at it. */
	newWallet(user: string, walletId: string): Promise<void>;
	/** Makes an entry older (they are made now, and "newest first" needs a known order). */
	backdate(id: unknown, createdAt: Date): Promise<void>;
	count(): Promise<number>;
}

const text = (value: unknown) => String(value);

export function walletHistoryRepositoryContract(world: () => HistoryWorld) {
	const w = () => world();
	const repo = () => w().repo;
	const mine = (user: string, fields: Record<string, any> = {}) =>
		repo().create({ user, ...fields });

	describe("create, find, update, remove", () => {
		it("keeps what it is given, gives every other field its default, and money comes back as numbers", async () => {
			const user = await w().newUser();
			const made = await mine(user, {
				amount: 250.5,
				prevBalance: 1000,
				balance: 1250.5,
				item_id: "WH|W|01|X",
				data: { reference: "R1", nested: { a: [1, 2] } },
				deviceProperties: { os: "linux" },
			});
			const found = await repo().findById(made._id);
			expect(found).toMatchObject({
				type: "debit",
				amount: 250.5,
				prevBalance: 1000,
				balance: 1250.5,
				item_id: "WH|W|01|X",
				usage: "wallet",
				description: "fund",
				title: "wallet",
				case: "auto",
				domain: "live",
				channel: "auth",
				status: true,
				statusText: "funded",
				transPath: "Transaction",
			});
			expect(text(found.user)).toBe(user);
			expect(found.data).toEqual({ reference: "R1", nested: { a: [1, 2] } });
			expect(found.deviceProperties).toEqual({ os: "linux" });
			expect(found.createdAt).toBeInstanceOf(Date);
		});

		it("findById of nobody is null; so are update and remove of nobody", async () => {
			const none = "a".repeat(24);
			expect(await repo().findById(none)).toBeNull();
			expect(await repo().update(none, { amount: 1 })).toBeNull();
			expect(await repo().remove(none)).toBeNull();
		});

		it("update answers with the entry AFTER the change and changes only what it is given", async () => {
			const user = await w().newUser();
			const made = await mine(user, { amount: 10, title: "bonus" });
			const after = await repo().update(made._id, {
				balance: 99,
				case: "manual",
			});
			expect(after).toMatchObject({
				balance: 99,
				case: "manual",
				amount: 10,
				title: "bonus",
			});
		});

		it("remove answers with what it removed, once", async () => {
			const user = await w().newUser();
			const made = await mine(user);
			expect(text((await repo().remove(made._id))._id)).toBe(text(made._id));
			expect(await repo().remove(made._id)).toBeNull();
			expect(await w().count()).toBe(0);
		});

		it("a reference to a transaction is found by it, and removed by it one entry at a time", async () => {
			const user = await w().newUser();
			const tx = await w().newTransaction(user);
			await mine(user, { transaction: tx, item_id: "first" });
			expect(text((await repo().findForTransaction(tx)).item_id)).toBe("first");
			expect((await repo().removeForTransaction(tx)).item_id).toBe("first");
			expect(await repo().findForTransaction(tx)).toBeNull();
			expect(await repo().removeForTransaction(tx)).toBeNull();
		});
	});

	describe("finding by what the provider sent", () => {
		it("by id list, ignoring ids that are not there", async () => {
			const user = await w().newUser();
			const a = await mine(user, { item_id: "a" });
			const b = await mine(user, { item_id: "b" });
			await mine(user, { item_id: "c" });
			const found = await repo().findByIds([a._id, b._id, "f".repeat(24)]);
			expect(found.map(h => h.item_id).sort()).toEqual(["a", "b"]);
			expect(await repo().findByIds([])).toEqual([]);
		});

		it("by the reference in the entry's data: a virtual account's, Flutterwave's, a card's", async () => {
			const user = await w().newUser();
			await mine(user, {
				item_id: "v",
				data: { transactionReference: "TR-1" },
			});
			await mine(user, { item_id: "f", data: { flw_ref: "FLW-1" } });
			await mine(user, { item_id: "c", data: { reference: "REF-1" } });
			expect(
				(await repo().findByData("transactionReference", "TR-1")).item_id
			).toBe("v");
			expect((await repo().findByData("flw_ref", "FLW-1")).item_id).toBe("f");
			expect((await repo().findByData("reference", "REF-1")).item_id).toBe("c");
			expect((await repo().findByFlutterwaveRef("FLW-1")).item_id).toBe("f");
			expect(await repo().findByData("reference", "nope")).toBeNull();
			expect(await repo().findByData("reference", "TR-1")).toBeNull();
		});

		it("referral payments: those for this person brought by that referrer, and no others", async () => {
			const referrer = await w().newUser();
			const a = await w().newUser();
			const b = await w().newUser();
			const pay = (who: string, title = "referral") =>
				mine(referrer, { title, data: { user: who, referee: referrer } });
			await pay(a);
			await pay(a);
			await pay(b);
			await pay(a, "wallet"); // not a referral bonus
			expect(await repo().findReferralPayments(a, referrer)).toHaveLength(2);
			expect(await repo().findReferralPayments(b, referrer)).toHaveLength(1);
			expect(await repo().findReferralPayments(a, b)).toHaveLength(0);
		});
	});

	describe("what a person has had", () => {
		it("top-ups of a person: theirs only, titled wallet, newest first, with who they are and no secret", async () => {
			const ada = await w().newUser({ firstName: "Ada", lastName: "Obi" });
			const bob = await w().newUser();
			const old = await mine(ada, { item_id: "old" });
			const recent = await mine(ada, { item_id: "recent" });
			await mine(ada, { title: "bonus", item_id: "not-a-top-up" });
			await mine(bob, { item_id: "bobs" });
			await w().backdate(old._id, new Date("2024-01-01"));
			await w().backdate(recent._id, new Date("2025-01-01"));
			const rows = await repo().topUpsOfUser(ada);
			expect(rows.map(r => r.item_id)).toEqual(["recent", "old"]);
			expect(rows[0].user).toMatchObject({ firstName: "Ada", lastName: "Obi" });
			const json = JSON.stringify(rows);
			for (const secret of [
				"password",
				"token",
				"bvn",
				"$2a$secret",
				"CODE-123",
				"22222222222",
			])
				expect(json).not.toContain(secret);
		});

		it("totals of a person in a domain: purchases (debits that are not transfers), commission, top-ups, bonus", async () => {
			const user = await w().newUser();
			const other = await w().newUser();
			const e = (fields: Record<string, any>, who = user) => mine(who, fields);
			await e({ type: "debit", title: "wallet", usage: "data", amount: 100 });
			await e({ type: "debit", title: "wallet", usage: "airtime", amount: 50 });
			await e({ type: "debit", title: "wallet", usage: "wallet", amount: 999 }); // a transfer
			await e({ type: "credit", title: "commission", amount: 7 });
			await e({ type: "credit", title: "wallet", amount: 300 });
			await e({ type: "credit", title: "bonus", amount: 20 });
			await e({
				type: "debit",
				title: "wallet",
				usage: "data",
				amount: 5,
				domain: "test",
			});
			await e(
				{ type: "debit", title: "wallet", usage: "data", amount: 1000 },
				other
			);
			expect(await repo().totalsOfUser(user, "live")).toEqual({
				purchase: 150,
				commission: 7,
				wallet: 300,
				bonus: 20,
			});
			expect(await repo().totalsOfUser(user, "test")).toEqual({
				purchase: 5,
				commission: 0,
				wallet: 0,
				bonus: 0,
			});
		});
	});

	describe("pages of the wallet's entries", () => {
		const seed = async () => {
			const ada = await w().newUser({ firstName: "Ada", lastName: "Obi" });
			const bob = await w().newUser({ firstName: "Bob", lastName: "Eze" });
			const tx = await w().newTransaction(ada, { reference: "TX-REF-1" });
			const rows: any[] = [];
			for (let i = 1; i <= 5; i++) {
				const h = await mine(i % 2 ? ada : bob, {
					item_id: `ITEM0${i}`,
					description: i === 3 ? "Monthly TOP-UP" : `entry ${i}`,
					amount: i * 100,
					balance: i * 1000,
					prevBalance: i * 1000 - i * 100,
					title: i === 4 ? "bonus" : "wallet",
					transaction: i === 1 ? tx : undefined,
				});
				await w().backdate(h._id, new Date(2025, 0, i));
				rows.push(h);
			}
			await mine(ada, { item_id: "elsewhere", domain: "test" });
			return { ada, bob, tx, rows };
		};
		const query = (page?: number, limit?: number, sort?: string) => ({
			page,
			limit,
			sort,
		});

		it("newest first by default, with the person and the transaction, and how many there are in all", async () => {
			const { ada, tx } = await seed();
			const { data, total } = await repo().pageOfHistory(
				{ domain: "live" },
				{}
			);
			expect(total).toBe(5);
			expect(data.map(d => d.item_id)).toEqual(
				[5, 4, 3, 2, 1].map(i => `ITEM0${i}`)
			);
			const first = data[4];
			expect(first.user).toMatchObject({ firstName: "Ada", lastName: "Obi" });
			expect(text(first.user._id)).toBe(ada);
			expect(first.transaction).toMatchObject({ reference: "TX-REF-1" });
			expect(text(first.transaction._id)).toBe(tx);
			expect(data[0].transaction ?? null).toBeNull();
			expect(JSON.stringify(data)).not.toMatch(/password|\$2a\$secret|bvn/);
		});

		it("narrows by person, by title, and by the domain", async () => {
			const { ada, bob } = await seed();
			expect(
				(await repo().pageOfHistory({ domain: "live", userId: ada }, {})).total
			).toBe(3);
			expect(
				(await repo().pageOfHistory({ domain: "live", userId: bob }, {})).total
			).toBe(2);
			expect(
				(await repo().pageOfHistory({ domain: "live", title: "bonus" }, {}))
					.total
			).toBe(1);
			expect((await repo().pageOfHistory({ domain: "test" }, {})).total).toBe(
				1
			);
		});

		it("pages with ?page and ?limit, and sorts by ?sort", async () => {
			await seed();
			const page2 = await repo().pageOfHistory({ domain: "live" }, query(2, 2));
			expect(page2.total).toBe(5);
			expect(page2.data.map(d => d.amount)).toEqual([300, 200]);
			const byAmount = await repo().pageOfHistory(
				{ domain: "live" },
				query(1, 10, "amount")
			);
			expect(byAmount.data.map(d => d.amount)).toEqual([
				100, 200, 300, 400, 500,
			]);
			const desc = await repo().pageOfHistory(
				{ domain: "live" },
				query(1, 3, "-amount")
			);
			expect(desc.data.map(d => d.amount)).toEqual([500, 400, 300]);
		});

		it("searches the item id and the description (any letter case), and a number finds amounts and balances", async () => {
			await seed();
			const search = (s: string) =>
				repo().pageOfHistory({ domain: "live", search: s }, {});
			expect((await search("top-up")).data.map(d => d.amount)).toEqual([300]);
			expect((await search("item02")).data.map(d => d.amount)).toEqual([200]);
			expect((await search("ENTRY")).total).toBe(4);
			expect((await search("400")).data.map(d => d.amount)).toEqual([400]); // the amount
			expect((await search("3000")).data.map(d => d.amount)).toEqual([300]); // the balance
			expect((await search("zzz-nothing")).total).toBe(0);
		});

		it("manual entries of a domain, with the person and their wallet id", async () => {
			const ada = await w().newUser({ firstName: "Ada", lastName: "Obi" });
			await w().newWallet(ada, "W-ADA-1");
			await mine(ada, { case: "manual", item_id: "m1" });
			await mine(ada, { case: "auto", item_id: "a1" });
			await mine(ada, { case: "manual", item_id: "m-test", domain: "test" });
			const { data, total } = await repo().pageOfManual("live", {});
			expect(total).toBe(1);
			expect(data[0].item_id).toBe("m1");
			expect(data[0].user).toMatchObject({ firstName: "Ada" });
			expect(data[0].user.wallet.wallet_id).toBe("W-ADA-1");
			expect(JSON.stringify(data)).not.toMatch(/password|\$2a\$secret|bvn/);
		});
	});

	describe("serial numbers", () => {
		const since = () => new Date(Date.now() - 24 * 3600 * 1000).toISOString();
		it("the next one follows the highest in the scope, in its category, for that person only", async () => {
			const ada = await w().newUser();
			const bob = await w().newUser();
			await mine(ada, { title: "wallet", item_id: "WH|W|01|s" });
			await mine(ada, { title: "wallet", item_id: "WH|W|04|s" });
			await mine(ada, { title: "wallet", item_id: "WH|C|09|s" }); // another category
			await mine(bob, { title: "wallet", item_id: "WH|W|20|s" });
			const next = await repo().nextSerial("WH|W", {
				user: ada,
				title: "wallet",
				createdAt: { $gte: since() },
			});
			expect(next).toMatch(/^WH\|W\|05\|\d{14}(AM|PM)\d{3}$/);
			expect(await repo().nextSerial("WH|W", { user: bob })).toMatch(
				/^WH\|W\|21\|/
			);
			expect(await repo().nextSerial("WH|X", { user: ada })).toMatch(
				/^WH\|X\|01\|/
			);
		});

		it("an entry older than the window does not count; neither does another title", async () => {
			const ada = await w().newUser();
			const old = await mine(ada, { title: "wallet", item_id: "WH|W|07|s" });
			await w().backdate(old._id, new Date(Date.now() - 3 * 24 * 3600 * 1000));
			await mine(ada, { title: "bonus", item_id: "WH|W|08|s" });
			expect(
				await repo().nextSerial("WH|W", {
					user: ada,
					title: "wallet",
					createdAt: { $gte: since() },
				})
			).toMatch(/^WH\|W\|01\|/);
		});
	});
}
