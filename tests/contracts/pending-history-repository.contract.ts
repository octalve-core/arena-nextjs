// What the pending-history repository must do on whichever database answers (ADR 0015, rule 2). Run by
// tests/integration/pending-history-repository.test.ts (MongoDB) and tests/postgres/pending-history-repository.test.ts.
import { describe, expect, it } from "vitest";
import {
	isDuplicateFundingKey,
	type PendingHistoryRepository,
} from "@/server/repositories/pending-history.repository";

export interface PendingWorld {
	repo: PendingHistoryRepository;
	newUser(overrides?: Record<string, any>): Promise<string>;
	/** A wallet-history entry (what a funding points at), optionally of another person. */
	newHistory(user: string, fields?: Record<string, any>): Promise<string>;
	backdate(id: unknown, createdAt: Date): Promise<void>;
	count(): Promise<number>;
}

const text = (value: unknown) => String(value);
const rows = (list: any[]) =>
	[...list]
		.sort((a, b) => (JSON.stringify(a._id) < JSON.stringify(b._id) ? -1 : 1))
		.map(r => ({ _id: { ...r._id }, total: r.total, count: r.count }));

export function pendingHistoryRepositoryContract(world: () => PendingWorld) {
	const w = () => world();
	const repo = () => w().repo;
	const fund = async (user: string, fields: Record<string, any> = {}) =>
		repo().create({ user, data: { reference: "x" }, ...fields });

	describe("create, find, update, remove", () => {
		it("keeps what it is given and defaults the rest", async () => {
			const user = await w().newUser();
			const made = await repo().create({
				user,
				amount: 1500.5,
				data: { reference: "R1", nested: { a: [1] } },
				banks: { bank_name: "GTB" },
				fundingKey: "paystack:R1",
			});
			expect(await repo().findById(made._id)).toMatchObject({
				amount: 1500.5,
				status: false,
				statusText: "pending",
				domain: "live",
				type: "virtual",
				provider: "paystack",
				action: "approved",
				fundingKey: "paystack:R1",
				data: { reference: "R1", nested: { a: [1] } },
				banks: { bank_name: "GTB" },
			});
		});

		it("refuses a record without data", async () => {
			const user = await w().newUser();
			await expect(repo().create({ user, amount: 1 })).rejects.toBeTruthy();
			expect(await w().count()).toBe(0);
		});

		it("update answers AFTER the change; remove answers with the record, once; nobody is null", async () => {
			const user = await w().newUser();
			const made = await fund(user, { amount: 5 });
			const after = await repo().update(made._id, {
				statusText: "success",
				status: true,
			});
			expect(after).toMatchObject({
				statusText: "success",
				status: true,
				amount: 5,
			});
			expect(await repo().update("a".repeat(24), { amount: 1 })).toBeNull();
			expect(text((await repo().remove(made._id))._id)).toBe(text(made._id));
			expect(await repo().remove(made._id)).toBeNull();
			expect(await repo().findById("a".repeat(24))).toBeNull();
		});

		it("setAction sets only the action", async () => {
			const user = await w().newUser();
			const made = await fund(user, { amount: 9, action: "pending" });
			expect(await repo().setAction(made._id, "declined")).toMatchObject({
				action: "declined",
				amount: 9,
			});
		});
	});

	describe("finding by what the provider sent", () => {
		it("each reference lives where its provider puts it", async () => {
			const user = await w().newUser();
			const mk = (type: string, data: any, extra: any = {}) =>
				fund(user, { type, data, ...extra });
			const webhook = await mk("card", { reference: "REF-W" });
			const client = await mk("card", { data: { reference: "REF-C" } });
			const transfer = await mk("transfer", { transfer_code: "TRF-1" });
			const monnify = await mk("virtual", { transactionReference: "MNF-1" });
			const flw = await mk("card", { flw_ref: "FLW-1" });
			const is = async (found: PromiseLike<any>, made: any) =>
				expect(text((await found)?._id)).toBe(text(made._id));
			await is(repo().findByEitherReference("REF-W"), webhook);
			await is(repo().findByEitherReference("REF-C"), client);
			await is(repo().findByNestedReference("REF-C"), client);
			expect(await repo().findByNestedReference("REF-W")).toBeNull();
			await is(repo().findByTransferCode("TRF-1"), transfer);
			await is(repo().findByMonnifyReference("MNF-1"), monnify);
			await is(repo().findByFlutterwaveRef("FLW-1"), flw);
			for (const find of [
				() => repo().findByEitherReference("nope"),
				() => repo().findByTransferCode("nope"),
				() => repo().findByMonnifyReference("nope"),
				() => repo().findByFlutterwaveRef("nope"),
				() => repo().findByNestedReference("nope"),
			])
				expect(await find()).toBeNull();
		});

		it("finds by funding key, and by nothing else that looks alike", async () => {
			const user = await w().newUser();
			const made = await fund(user, { fundingKey: "monnify:ABC" });
			expect(text((await repo().findByFundingKey("monnify:ABC"))._id)).toBe(
				text(made._id)
			);
			expect(await repo().findByFundingKey("monnify:abc")).toBeNull();
			expect(await repo().findByFundingKey("monnify:")).toBeNull();
		});

		it("updates a person's still-open card payment, found by the reference the provider gave", async () => {
			const ada = await w().newUser();
			const bob = await w().newUser();
			await fund(ada, { type: "card", data: { reference: "OPEN-1" } });
			await fund(bob, { type: "card", data: { reference: "OPEN-1" } });
			const after = await repo().updateOpenCardPayment("OPEN-1", ada, {
				data: { reference: "OPEN-1", status: "send_pin" },
				statusText: "send_pin",
			});
			expect(after).toMatchObject({
				statusText: "send_pin",
				data: { status: "send_pin" },
			});
			expect(text(after.user)).toBe(ada);
			expect(
				await repo().updateOpenCardPayment("OPEN-1", await w().newUser(), {
					statusText: "x",
				})
			).toBeNull();
			expect(
				await repo().updateOpenCardPayment("nope", ada, { statusText: "x" })
			).toBeNull();
			// Bob's is untouched
			const bobs = (await repo().findByEitherReference("OPEN-1"))!;
			expect([text(ada), text(bob)]).toContain(text(bobs.user));
		});
	});

	describe("the funding key: one funding per provider reference", () => {
		it("a second record with the same key is refused, and the refusal is recognisable as a duplicate", async () => {
			const user = await w().newUser();
			await fund(user, { fundingKey: "paystack:R9" });
			const error: any = await fund(user, { fundingKey: "paystack:R9" }).catch(
				e => e
			);
			expect(error).toBeInstanceOf(Error);
			expect(isDuplicateFundingKey(error)).toBe(true);
			expect(await w().count()).toBe(1);
		});

		it("other errors are not mistaken for a duplicate", async () => {
			const user = await w().newUser();
			const noData: any = await (async () => repo().create({ user }))().catch(
				e => e
			);
			expect(isDuplicateFundingKey(noData)).toBe(false);
			expect(isDuplicateFundingKey(new Error("fundingKey"))).toBe(false);
			expect(isDuplicateFundingKey(undefined)).toBe(false);
			expect(
				isDuplicateFundingKey({ code: 11000, message: "email_1 dup key" })
			).toBe(false);
			expect(
				isDuplicateFundingKey({
					code: "P2002",
					meta: {
						driverAdapterError: {
							cause: { constraint: { index: "users_email_key" } },
						},
					},
				})
			).toBe(false);
		});

		it("records without a key do not collide with each other", async () => {
			const user = await w().newUser();
			await fund(user);
			await fund(user);
			await fund(user, { fundingKey: undefined });
			expect(await w().count()).toBe(3);
		});

		it("twenty deliveries of the same event at the same moment: exactly one is recorded", async () => {
			const user = await w().newUser();
			const results = await Promise.allSettled(
				Array.from({ length: 20 }, () =>
					fund(user, { fundingKey: "monnify:SAME", amount: 100 })
				)
			);
			expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
			const refused = results.filter(
				(r): r is PromiseRejectedResult => r.status === "rejected"
			);
			expect(refused).toHaveLength(19);
			expect(refused.every(r => isDuplicateFundingKey(r.reason))).toBe(true);
			expect(await w().count()).toBe(1);
		});
	});

	describe("claims: only one caller moves the money", () => {
		it("decide records the decision and answers with the record AS IT WAS, once", async () => {
			const user = await w().newUser();
			const made = await fund(user, { action: "pending", amount: 40 });
			const was = await repo().decide(made._id, "approved");
			expect(was).toMatchObject({ action: "pending", amount: 40 });
			expect((await repo().findById(made._id)).action).toBe("approved");
			expect(await repo().decide(made._id, "declined")).toBeNull();
			expect((await repo().findById(made._id)).action).toBe("approved");
			expect(await repo().decide("a".repeat(24), "approved")).toBeNull();
		});

		it("a declined record cannot be decided again either", async () => {
			const user = await w().newUser();
			const made = await fund(user, { action: "pending" });
			expect(await repo().decide(made._id, "declined")).not.toBeNull();
			expect(await repo().decide(made._id, "approved")).toBeNull();
			expect((await repo().findById(made._id)).action).toBe("declined");
		});

		it("twenty approvals at the same moment: exactly one wins", async () => {
			const user = await w().newUser();
			const made = await fund(user, { action: "pending" });
			const results = await Promise.all(
				Array.from({ length: 20 }, () => repo().decide(made._id, "approved"))
			);
			expect(results.filter(Boolean)).toHaveLength(1);
		});

		it("settle changes a record unless it is already a success (any letter case), and answers with it as it was", async () => {
			const user = await w().newUser();
			const made = await fund(user, { statusText: "pending" });
			const was = await repo().settleUnlessSuccess(made._id, {
				statusText: "success",
				status: true,
			});
			expect(was).toMatchObject({ statusText: "pending", status: false });
			expect(
				await repo().settleUnlessSuccess(made._id, { statusText: "failed" })
			).toBeNull();
			expect((await repo().findById(made._id)).statusText).toBe("success");
			const loud = await fund(user, { statusText: "SUCCESS" });
			expect(
				await repo().settleUnlessSuccess(loud._id, { statusText: "failed" })
			).toBeNull();
			const near = await fund(user, { statusText: "successful-ish" });
			expect(
				await repo().settleUnlessSuccess(near._id, { statusText: "failed" })
			).not.toBeNull();
		});

		it("twenty settlements at the same moment: exactly one gets the record", async () => {
			const user = await w().newUser();
			const made = await fund(user, { statusText: "pending" });
			const results = await Promise.all(
				Array.from({ length: 20 }, () =>
					repo().settleUnlessSuccess(made._id, {
						statusText: "success",
						status: true,
					})
				)
			);
			expect(results.filter(Boolean)).toHaveLength(1);
		});
	});

	describe("showing them to the agent", () => {
		const seed = async () => {
			const ada = await w().newUser({ firstName: "Ada", lastName: "Obi" });
			const bob = await w().newUser({ firstName: "Bob", lastName: "Eze" });
			const adaHistory = await w().newHistory(ada, {
				item_id: "H-ADA",
				amount: 100,
			});
			const bobHistory = await w().newHistory(bob, {
				item_id: "H-BOB",
				amount: 100,
			});
			return { ada, bob, adaHistory, bobHistory };
		};

		it("one record with the people and entries it refers to, and no secret", async () => {
			const { ada, bob, adaHistory, bobHistory } = await seed();
			const made = await fund(ada, {
				type: "transfer",
				wallet: adaHistory,
				wallet2: bobHistory,
				amount: 100,
			});
			const shown = await repo().findDetailed(made._id);
			expect(shown.user).toMatchObject({ firstName: "Ada", lastName: "Obi" });
			expect(text(shown.user._id)).toBe(ada);
			expect(shown.wallet).toMatchObject({ item_id: "H-ADA", amount: 100 });
			expect(shown.wallet2).toMatchObject({ item_id: "H-BOB" });
			expect(shown.wallet2.user).toMatchObject({
				firstName: "Bob",
				lastName: "Eze",
			});
			expect(text(shown.wallet2.user._id)).toBe(bob);
			expect(JSON.stringify(shown)).not.toMatch(
				/password|\$2a\$secret|bvn|CODE-123/
			);
			expect(await repo().findDetailed("a".repeat(24))).toBeNull();
		});

		it("a record with no entries shows none", async () => {
			const { ada } = await seed();
			const made = await fund(ada);
			const shown = await repo().findDetailed(made._id);
			expect(shown.wallet ?? null).toBeNull();
			expect(shown.wallet2 ?? null).toBeNull();
		});

		it("those waiting for the agent: not approved, of one type and domain, newest first, narrowed by who or how much", async () => {
			const { ada, bob } = await seed();
			const mk = async (user: string, at: string, fields: any) => {
				const made = await fund(user, fields);
				await w().backdate(made._id, new Date(at));
				return made;
			};
			await mk(ada, "2025-01-01", {
				type: "transfer",
				action: "pending",
				amount: 100,
			});
			await mk(bob, "2025-01-02", {
				type: "transfer",
				action: "declined",
				amount: 250,
			});
			await mk(bob, "2025-01-03", {
				type: "transfer",
				action: "approved",
				amount: 300,
			});
			await mk(ada, "2025-01-04", {
				type: "card",
				action: "pending",
				amount: 400,
			});
			await mk(ada, "2025-01-05", {
				type: "transfer",
				action: "pending",
				amount: 500,
				domain: "test",
			});
			const page = (search?: any, query: any = {}) =>
				repo().pageAwaitingApproval(
					{ domain: "live", type: "transfer", search },
					query
				);
			const amounts = (r: any) => r.data.map((d: any) => d.amount);
			expect(amounts(await page())).toEqual([250, 100]);
			expect((await page()).total).toBe(2);
			expect(amounts(await page("obi"))).toEqual([100]);
			expect(amounts(await page("BOB"))).toEqual([250]);
			expect(amounts(await page("250"))).toEqual([250]);
			expect((await page("nobody-by-this-name")).total).toBe(0);
			expect(amounts(await page(undefined, { limit: 1, page: 2 }))).toEqual([
				100,
			]);
			expect(amounts(await page(undefined, { sort: "amount" }))).toEqual([
				100, 250,
			]);
			expect((await page()).data[1].user).toMatchObject({ firstName: "Ada" });
		});

		it("the fundings of one provider: with a wallet entry, newest first, without the provider's payload", async () => {
			const { ada, bob, adaHistory, bobHistory } = await seed();
			const mk = async (user: string, at: string, fields: any) => {
				const made = await fund(user, {
					data: { secret: "PAYLOAD" },
					...fields,
				});
				await w().backdate(made._id, new Date(at));
			};
			await mk(ada, "2025-01-01", {
				provider: "monnify",
				wallet: adaHistory,
				amount: 100,
			});
			await mk(bob, "2025-01-02", {
				provider: "monnify",
				wallet: bobHistory,
				amount: 200,
			});
			await mk(ada, "2025-01-03", { provider: "monnify", amount: 300 }); // no wallet entry
			await mk(ada, "2025-01-04", {
				provider: "paystack",
				wallet: adaHistory,
				amount: 400,
			});
			const r = await repo().pageOfProviderFundings(
				{ provider: "MONNIFY" },
				{}
			);
			expect(r.total).toBe(2);
			expect(r.data.map((d: any) => d.amount)).toEqual([200, 100]);
			expect(r.data[0].user).toMatchObject({
				firstName: "Bob",
				lastName: "Eze",
			});
			expect(r.data[0].user.telephone).toBeUndefined();
			expect(r.data[0].wallet).toMatchObject({ item_id: "H-BOB", amount: 100 });
			const json = JSON.stringify(r.data);
			expect(json).not.toContain("PAYLOAD");
			expect(json).not.toMatch(/password|\$2a\$secret|bvn|CODE-123/);
			expect(
				(
					await repo().pageOfProviderFundings(
						{ provider: "monnify", search: "obi" },
						{}
					)
				).data.map((d: any) => d.amount)
			).toEqual([100]);
		});
	});

	describe("what each funding provider brought in (+01 clock, Sunday weeks)", () => {
		it("approved live fundings per provider, per month, day of the year and week", async () => {
			const user = await w().newUser();
			const mk = async (
				at: string,
				provider: string,
				amount: number,
				fields: any = {}
			) => {
				const made = await fund(user, {
					provider,
					amount,
					action: "approved",
					...fields,
				});
				await w().backdate(made._id, new Date(at));
			};
			await mk("2025-03-31T23:30:00Z", "paystack", 100); // 2025-04-01 00:30 +01: day 91, week 13
			await mk("2025-04-01T10:00:00Z", "paystack", 50);
			await mk("2024-12-31T23:30:00Z", "paystack", 10); // 2025-01-01 +01: day 1, week 0
			await mk("2025-04-01T10:00:00Z", "monnify", 7);
			await mk("2025-04-01T10:00:00Z", "paystack", 999, { action: "pending" });
			await mk("2025-04-01T10:00:00Z", "paystack", 999, { domain: "test" });
			const all = await repo().fundingByProvider();
			expect(Object.keys(all).sort()).toEqual([
				"budpay",
				"flutterwave",
				"manual",
				"monnify",
				"paystack",
			]);
			expect(rows(all.paystack.monthly)).toEqual([
				{ _id: { month: 1, year: 2025 }, total: 10, count: 1 },
				{ _id: { month: 4, year: 2025 }, total: 150, count: 2 },
			]);
			expect(rows(all.paystack.daily)).toEqual([
				{ _id: { day: 1, year: 2025 }, total: 10, count: 1 },
				{ _id: { day: 91, year: 2025 }, total: 150, count: 2 },
			]);
			expect(rows(all.paystack.weekly)).toEqual([
				{ _id: { week: 0, year: 2025 }, total: 10, count: 1 },
				{ _id: { week: 13, year: 2025 }, total: 150, count: 2 },
			]);
			expect(rows(all.monnify.monthly)).toEqual([
				{ _id: { month: 4, year: 2025 }, total: 7, count: 1 },
			]);
			expect(all.flutterwave.monthly).toEqual([]);
		});
	});
}
