// What the transaction repository must do on whichever database answers (ADR 0015, rule 2). Run by
// tests/integration/transaction-repository.test.ts (MongoDB) and tests/postgres/transaction-repository.test.ts
// (PostgreSQL). The reports use dates on the +01 midnight and on week boundaries, with the totals worked out by hand:
// both databases must agree with the same numbers.
import { describe, expect, it } from "vitest";
import type { TransactionRepository } from "@/server/repositories/transaction.repository";

export interface TransactionWorld {
	repo: TransactionRepository;
	newUser(overrides?: Record<string, any>): Promise<string>;
	backdate(id: unknown, createdAt: Date): Promise<void>;
	count(): Promise<number>;
}

const text = (value: unknown) => String(value);
const byKey = (rows: any[]) =>
	[...rows].sort((a, b) =>
		JSON.stringify(a._id) < JSON.stringify(b._id) ? -1 : 1
	);
const plainRows = (rows: any[]) =>
	byKey(rows).map(r => ({ _id: { ...r._id }, total: r.total, count: r.count }));

export function transactionRepositoryContract(world: () => TransactionWorld) {
	const w = () => world();
	const repo = () => w().repo;
	let n = 0;
	const tx = (user: string, fields: Record<string, any> = {}) =>
		repo().create({
			user,
			reference: `REF-${++n}`,
			amount: 100,
			statusText: "successful",
			code: 200,
			...fields,
		});
	/** A completed live sale on a known date. */
	const sale = async (
		user: string,
		at: string,
		amount: number,
		fields: Record<string, any> = {}
	) => {
		const made = await tx(user, { amount, ...fields });
		await w().backdate(made._id, new Date(at));
		return made;
	};

	describe("create, find, update, remove", () => {
		it("keeps what it is given and defaults the rest; money comes back as numbers, documents as documents", async () => {
			const user = await w().newUser();
			const made = await tx(user, {
				amount: 250.5,
				profit: 12.25,
				prevBalance: 1000,
				balance: 749.5,
				properties: { resData: { code: 200, token: "T" }, network: "MTN" },
				deviceProperties: { os: "linux" },
				item_id: "TN|A|01|x",
			});
			const found = await repo().findById(made._id);
			expect(found).toMatchObject({
				amount: 250.5,
				profit: 12.25,
				prevBalance: 1000,
				balance: 749.5,
				type: "transaction",
				description: "",
				provider: "",
				transactionType: "",
				statusText: "successful",
				status: true,
				domain: "live",
				channel: "auth",
				case: "auto",
				code: 200,
				item_id: "TN|A|01|x",
			});
			expect(text(found.user)).toBe(user);
			expect(found.properties).toEqual({
				resData: { code: 200, token: "T" },
				network: "MTN",
			});
			expect(found.createdAt).toBeInstanceOf(Date);
		});

		it("refuses a transaction without a reference or an amount", async () => {
			const user = await w().newUser();
			await expect(repo().create({ user, amount: 1 })).rejects.toBeTruthy();
			await expect(
				repo().create({ user, reference: "r" })
			).rejects.toBeTruthy();
			expect(await w().count()).toBe(0);
		});

		it("finds by reference, by id and (the reseller API's) by id on the api channel only", async () => {
			const user = await w().newUser();
			const web = await tx(user, { reference: "BY-REF" });
			const api = await tx(user, { channel: "api" });
			expect(text((await repo().findByReference("BY-REF"))._id)).toBe(
				text(web._id)
			);
			expect(await repo().findByReference("nope")).toBeNull();
			expect(text((await repo().findApiTransaction(api._id))._id)).toBe(
				text(api._id)
			);
			expect(await repo().findApiTransaction(web._id)).toBeNull();
			expect(await repo().findById("a".repeat(24))).toBeNull();
		});

		it("update answers AFTER the change and changes only what it is given; remove answers with the record, once", async () => {
			const user = await w().newUser();
			const made = await tx(user, { statusText: "pending", amount: 10 });
			const after = await repo().update(made._id, {
				statusText: "failed",
				status: false,
			});
			expect(after).toMatchObject({
				statusText: "failed",
				status: false,
				amount: 10,
			});
			expect(await repo().update("a".repeat(24), { amount: 1 })).toBeNull();
			expect(text((await repo().remove(made._id))._id)).toBe(text(made._id));
			expect(await repo().remove(made._id)).toBeNull();
		});

		it("shows a transaction with who made it, and the agent's profit only when it may", async () => {
			const user = await w().newUser({ firstName: "Ada", lastName: "Obi" });
			const made = await tx(user, { profit: 33 });
			const agentView = await repo().findForDisplay(made._id, false);
			const otherView = await repo().findForDisplay(made._id, true);
			expect(agentView.profit).toBe(33);
			expect(otherView.profit).toBeUndefined();
			expect(JSON.parse(JSON.stringify(otherView))).not.toHaveProperty(
				"profit"
			);
			expect(otherView.user).toMatchObject({
				firstName: "Ada",
				lastName: "Obi",
			});
			expect(JSON.stringify(otherView)).not.toMatch(
				/password|\$2a\$secret|bvn|CODE-123/
			);
			expect(await repo().findForDisplay("a".repeat(24), false)).toBeNull();
		});
	});

	describe("what a person has bought", () => {
		it("the total of completed purchases, and the history newest first with who they are", async () => {
			const ada = await w().newUser({ firstName: "Ada", lastName: "Obi" });
			const bob = await w().newUser();
			const a = await tx(ada, { amount: 100, item_id: "a" });
			const b = await tx(ada, { amount: 40, item_id: "b" });
			await tx(ada, { amount: 7, status: false, item_id: "failed" });
			await tx(bob, { amount: 999 });
			await w().backdate(a._id, new Date("2025-01-01"));
			await w().backdate(b._id, new Date("2025-02-01"));
			expect(await repo().totalSuccessfulAmount(ada)).toBe(140);
			expect(await repo().totalSuccessfulAmount(await w().newUser())).toBe(0);
			const history = await repo().historyOfUser(ada);
			expect(history.map(h => h.item_id)).toEqual(["failed", "b", "a"]); // newest first
			expect(history[0].user).toMatchObject({
				firstName: "Ada",
				lastName: "Obi",
			});
			expect(JSON.stringify(history)).not.toMatch(
				/password|\$2a\$secret|bvn|CODE-123/
			);
		});
	});

	describe("a page of transactions", () => {
		const seed = async () => {
			const ada = await w().newUser({ firstName: "Ada", lastName: "Obi" });
			const bob = await w().newUser({ firstName: "Bob", lastName: "Eze" });
			const rows = [
				await sale(ada, "2025-01-01T10:00:00Z", 100, {
					type: "airtime",
					item_id: "TN|A|01",
					description: "MTN airtime",
					transactionType: "Airtime Topup",
					properties: { network: "MTN" },
					profit: 5,
				}),
				await sale(ada, "2025-01-02T10:00:00Z", 200, {
					type: "data",
					item_id: "TN|D|01",
					description: "Glo 1GB",
					transactionType: "Data Bundle",
					properties: { network: "GLO" },
					profit: 9,
				}),
				await sale(bob, "2025-01-03T10:00:00Z", 300, {
					type: "airtime",
					item_id: "TN|A|02",
					description: "Airtel airtime",
					transactionType: "Airtime Topup",
					properties: { network: "AIRTEL" },
					profit: 1,
				}),
				await sale(bob, "2025-01-04T10:00:00Z", 400, {
					type: "cable",
					item_id: "TN|C|01",
					description: "Startimes sub",
					status: false,
					code: 400,
					statusText: "pending",
				}),
				await sale(ada, "2025-01-05T10:00:00Z", 500, {
					type: "airtime",
					item_id: "TN|A|03",
					domain: "test",
				}),
			];
			return { ada, bob, rows };
		};
		const page = (criteria: any, requestQuery: any = {}, profit = true) =>
			repo().pageOf({ domain: "live", ...criteria }, requestQuery, profit);
		const amounts = (r: { data: any[] }) => r.data.map(d => d.amount);

		it("newest first by default, with who made each; total counts all that match", async () => {
			const { ada } = await seed();
			const r = await page({});
			expect(r.total).toBe(4);
			expect(amounts(r)).toEqual([400, 300, 200, 100]);
			expect(r.data[3].user).toMatchObject({ firstName: "Ada" });
			expect(text(r.data[3].user._id)).toBe(ada);
		});

		it("the agent's profit is shown only when asked for (checked in the JSON a response is made of)", async () => {
			await seed();
			const json = async (showProfit: boolean) =>
				JSON.parse(JSON.stringify((await page({}, {}, showProfit)).data));
			expect((await json(true)).every((d: any) => d.profit !== undefined)).toBe(
				true
			);
			expect((await json(false)).some((d: any) => "profit" in d)).toBe(false);
		});

		it("narrows by person, kind, delivered, code, domain, dates", async () => {
			const { ada, bob } = await seed();
			expect((await page({ user: ada })).total).toBe(2);
			expect((await page({ user: bob })).total).toBe(2);
			expect(amounts(await page({ type: "airtime" }))).toEqual([300, 100]);
			expect(amounts(await page({ delivered: true }))).toEqual([300, 200, 100]);
			expect(amounts(await page({ code: 400 }))).toEqual([400]);
			expect(amounts(await page({ delivered: true, code: 300 }))).toEqual([]);
			expect((await repo().pageOf({ domain: "test" }, {}, true)).total).toBe(1);
			expect(amounts(await page({ since: "2025-01-02T00:00:00Z" }))).toEqual([
				400, 300, 200,
			]);
			expect(
				amounts(
					await page({
						since: "2025-01-02T00:00:00Z",
						before: "2025-01-04T00:00:00Z",
					})
				)
			).toEqual([300, 200]);
		});

		it("delivered means paid for AND answered 200: a sale that is not paid for is not delivered, whatever its code", async () => {
			const { ada } = await seed();
			await sale(ada, "2025-01-06T10:00:00Z", 77, { status: false, code: 200 });
			expect(amounts(await page({ delivered: true }))).toEqual([300, 200, 100]);
			expect(amounts(await page({ code: 200 }))).toContain(77);
		});

		it("narrows by words found anywhere in a text, in any letter case", async () => {
			await seed();
			expect(amounts(await page({ typeLike: "AIR" }))).toEqual([300, 100]);
			expect(amounts(await page({ categoryLike: "data" }))).toEqual([200]);
			expect(amounts(await page({ networkLike: "mtn" }))).toEqual([100]);
			expect(amounts(await page({ search: "glo" }))).toEqual([200]);
			expect(amounts(await page({ search: "startimes" }))).toEqual([400]);
			expect((await page({ search: "zzz" })).total).toBe(0);
		});

		it("pages with ?page and ?limit, and sorts by ?sort", async () => {
			await seed();
			expect(amounts(await page({}, { page: 2, limit: 3 }))).toEqual([100]);
			expect(amounts(await page({}, { sort: "amount" }))).toEqual([
				100, 200, 300, 400,
			]);
			expect(amounts(await page({}, { sort: "-amount", limit: 2 }))).toEqual([
				400, 300,
			]);
		});
	});

	describe("the reports (+01 clock, Sunday weeks)", () => {
		const seed = async () => {
			const agent = await w().newUser({ privilege: "agent" });
			const ada = await w().newUser();
			const bob = await w().newUser();
			// 2025-04-01 00:30 +01, a Tuesday, day 91, week 13
			await sale(ada, "2025-03-31T23:30:00Z", 100, {
				profit: 10,
				type: "airtime",
				transactionType: "Airtime",
				properties: { network: "MTN" },
			});
			// 2025-03-31 23:30 +01, a Monday, day 90, week 13
			await sale(ada, "2025-03-31T22:30:00Z", 50, {
				profit: 5,
				type: "data",
				transactionType: "Data",
				properties: { network: "GLO" },
			});
			// 2025-04-01 11:00 +01
			await sale(bob, "2025-04-01T10:00:00Z", 25, {
				profit: 2,
				type: "airtime",
				transactionType: "Airtime",
				properties: { network: "MTN" },
			});
			// 2025-01-01 00:30 +01, a Wednesday, day 1, week 0
			await sale(ada, "2024-12-31T23:30:00Z", 10, {
				profit: 1,
				type: "airtime",
				transactionType: "Airtime",
				properties: { network: "AIRTEL" },
			});
			// left out: not delivered, not code 200, not live
			await sale(ada, "2025-04-01T10:00:00Z", 999, { status: false });
			await sale(ada, "2025-04-01T10:00:00Z", 999, { code: 300 });
			await sale(ada, "2025-04-01T10:00:00Z", 999, { domain: "test" });
			return { agent, ada, bob };
		};

		it("the dashboard of an ordinary person is their own sales; an agent's first two are everyone's, the other two their own", async () => {
			const { agent, ada } = await seed();
			const own = await repo().salesSummary(
				{ _id: ada, privilege: "user" },
				"live"
			);
			expect(plainRows(own.dash1)).toEqual([
				{ _id: { month: 1, year: 2025 }, total: 10, count: 1 },
				{ _id: { month: 3, year: 2025 }, total: 50, count: 1 },
				{ _id: { month: 4, year: 2025 }, total: 100, count: 1 },
			]);
			expect(plainRows(own.dash2)).toEqual([
				{ _id: { day: 1, month: 1, year: 2025 }, total: 10, count: 1 },
				{ _id: { day: 90, month: 3, year: 2025 }, total: 50, count: 1 },
				{ _id: { day: 91, month: 4, year: 2025 }, total: 100, count: 1 },
			]);
			expect(plainRows(own.dash3)).toEqual(plainRows(own.dash1));
			expect(plainRows(own.dash4)).toEqual(plainRows(own.dash2));

			const all = await repo().salesSummary(
				{ _id: agent, privilege: "agent" },
				"live"
			);
			expect(plainRows(all.dash1)).toEqual([
				{ _id: { month: 1, year: 2025 }, total: 10, count: 1 },
				{ _id: { month: 3, year: 2025 }, total: 50, count: 1 },
				{ _id: { month: 4, year: 2025 }, total: 125, count: 2 },
			]);
			expect(plainRows(all.dash2)).toEqual([
				{ _id: { day: 1, month: 1, year: 2025 }, total: 10, count: 1 },
				{ _id: { day: 90, month: 3, year: 2025 }, total: 50, count: 1 },
				{ _id: { day: 91, month: 4, year: 2025 }, total: 125, count: 2 },
			]);
			expect(all.dash3).toEqual([]); // the agent has no sales of their own
			expect(all.dash4).toEqual([]);
		});

		it("the test domain is its own", async () => {
			const { ada } = await seed();
			const test = await repo().salesSummary(
				{ _id: ada, privilege: "user" },
				"test"
			);
			expect(plainRows(test.dash1)).toEqual([
				{ _id: { month: 4, year: 2025 }, total: 999, count: 1 },
			]);
		});

		it("counts today's sales: all of them for someone who sees everything, their own for anyone else", async () => {
			const agent = await w().newUser({ privilege: "agent" });
			const ada = await w().newUser();
			const bob = await w().newUser();
			await tx(ada);
			await tx(ada);
			await tx(bob);
			await tx(bob, { status: false });
			const old = await tx(ada);
			await w().backdate(old._id, new Date(Date.now() - 3 * 24 * 3600 * 1000));
			expect(
				(await repo().salesSummary({ _id: agent, privilege: "agent" }, "live"))
					.dayCount
			).toBe(3);
			expect(
				(await repo().salesSummary({ _id: ada, privilege: "user" }, "live"))
					.dayCount
			).toBe(2);
			expect(
				(
					await repo().salesSummary(
						{ _id: bob, privilege: "user", isAdmin: true },
						"live"
					)
				).dayCount
			).toBe(3);
		});

		it("totals per month, per day of the year and per week (weeks start on Sunday; the days before the first Sunday are week 0)", async () => {
			await seed();
			const t = await repo().periodTotals({});
			expect(plainRows(t.monthly)).toEqual([
				{ _id: { month: 1, year: 2025 }, total: 10, count: 1 },
				{ _id: { month: 3, year: 2025 }, total: 50, count: 1 },
				{ _id: { month: 4, year: 2025 }, total: 125, count: 2 },
			]);
			expect(plainRows(t.daily)).toEqual([
				{ _id: { day: 1, year: 2025 }, total: 10, count: 1 },
				{ _id: { day: 90, year: 2025 }, total: 50, count: 1 },
				{ _id: { day: 91, year: 2025 }, total: 125, count: 2 },
			]);
			expect(plainRows(t.weekly)).toEqual([
				{ _id: { week: 0, year: 2025 }, total: 10, count: 1 },
				{ _id: { week: 13, year: 2025 }, total: 175, count: 3 },
			]);
		});

		it("adds up the profit instead when asked, and narrows by kind, category and network", async () => {
			await seed();
			expect(
				plainRows((await repo().periodTotals({}, "profit")).monthly)
			).toEqual([
				{ _id: { month: 1, year: 2025 }, total: 1, count: 1 },
				{ _id: { month: 3, year: 2025 }, total: 5, count: 1 },
				{ _id: { month: 4, year: 2025 }, total: 12, count: 2 },
			]);
			const total = async (f: any) =>
				(await repo().periodTotals(f)).monthly.reduce((s, r) => s + r.total, 0);
			expect(await total({ type: "airtime" })).toBe(135);
			expect(await total({ typeLike: "AIR" })).toBe(135);
			expect(await total({ categoryLike: "data" })).toBe(50);
			expect(await total({ networkLike: "mtn" })).toBe(125);
			expect(await total({ networkLike: "nothing" })).toBe(0);
		});
	});

	describe("totals by kind of product", () => {
		it("adds up exactly what the list with the same criteria shows, largest amount first", async () => {
			const user = await w().newUser();
			const at = "2026-12-30T10:00:00.000Z";
			const sold = { status: true, domain: "live" };
			await sale(user, at, 10.1, { ...sold, type: "data", profit: 1 });
			await sale(user, at, 10.2, { ...sold, type: "data", profit: 0.5 });
			await sale(user, at, 900, { ...sold, type: "cables", profit: 9 });
			await sale(user, at, 50, { ...sold, type: "cables", code: 400 });
			await sale(user, "2026-12-31T10:00:00.000Z", 70, {
				...sold,
				type: "data",
			});
			const criteria = {
				domain: "live",
				delivered: true,
				since: "2026-12-29T23:00:00.000Z",
				before: "2026-12-30T23:00:00.000Z",
			};
			const rows = await repo().totalsByType(criteria);
			expect(rows).toEqual([
				{ type: "cables", count: 1, amount: 900, profit: 9 },
				{ type: "data", count: 2, amount: 20.3, profit: 1.5 },
			]);
			expect((await repo().pageOf(criteria, {}, true)).total).toBe(
				rows.reduce((all, row) => all + row.count, 0)
			);
		});
	});

	describe("serial numbers", () => {
		it("the next one follows the highest in the scope, for that person and kind only", async () => {
			const ada = await w().newUser();
			const bob = await w().newUser();
			await tx(ada, { type: "airtime", item_id: "TN|A|01|s" });
			await tx(ada, { type: "airtime", item_id: "TN|A|03|s" });
			await tx(ada, { type: "data", item_id: "TN|A|09|s" });
			await tx(bob, { type: "airtime", item_id: "TN|A|20|s" });
			expect(
				await repo().nextSerial("TN|A", { user: ada, type: "airtime" })
			).toMatch(/^TN\|A\|04\|\d{14}(AM|PM)\d{3}$/);
			expect(await repo().nextSerial("TN|A", { user: bob })).toMatch(
				/^TN\|A\|21\|/
			);
		});
	});

	describe("claiming a change: only while the transaction is still as the caller saw it", () => {
		it("applies the change and answers with the transaction as it WAS", async () => {
			const user = await w().newUser();
			const made = await tx(user, { code: 200, statusText: "successful" });
			const was = await repo().changeIf(
				made._id,
				{ code: 200 },
				{ statusText: "failed", code: 300 }
			);
			expect(was).toMatchObject({ code: 200, statusText: "successful" });
			expect(await repo().findById(made._id)).toMatchObject({
				code: 300,
				statusText: "failed",
			});
		});

		it("answers null and changes nothing when it is no longer so", async () => {
			const user = await w().newUser();
			const made = await tx(user, { code: 300 });
			expect(
				await repo().changeIf(made._id, { code: 200 }, { statusText: "x" })
			).toBeNull();
			expect((await repo().findById(made._id)).statusText).toBe("successful");
			expect(
				await repo().changeIf(
					"a".repeat(24),
					{ code: 200 },
					{ statusText: "x" }
				)
			).toBeNull();
		});

		it("the three guards: the code is this, the code is not this, the provider's last answer was this", async () => {
			const user = await w().newUser();
			const pending = await tx(user, {
				code: 400,
				properties: { resData: { code: 400 } },
			});
			expect(
				await repo().changeIf(
					pending._id,
					{ codeIsNot: 400 },
					{ statusText: "no" }
				)
			).toBeNull();
			expect(
				await repo().changeIf(
					pending._id,
					{ resCode: 200 },
					{ statusText: "no" }
				)
			).toBeNull();
			expect(
				await repo().changeIf(pending._id, { code: 200 }, { statusText: "no" })
			).toBeNull();
			expect(
				await repo().changeIf(
					pending._id,
					{ resCode: 400 },
					{ statusText: "yes", properties: { resData: { code: 200 } } }
				)
			).not.toBeNull();
			expect(
				await repo().changeIf(
					pending._id,
					{ codeIsNot: 200 },
					{ statusText: "again" }
				)
			).not.toBeNull();
			expect(await repo().findById(pending._id)).toMatchObject({
				statusText: "again",
				properties: { resData: { code: 200 } },
			});
		});

		it("the provider's answer must be the number asked for, not text that looks like it", async () => {
			const user = await w().newUser();
			const made = await tx(user, { properties: { resData: { code: "400" } } });
			expect(
				await repo().changeIf(made._id, { resCode: 400 }, { statusText: "x" })
			).toBeNull();
		});

		it("twenty claims at the same moment: exactly one wins", async () => {
			const user = await w().newUser();
			const made = await tx(user, {
				code: 400,
				properties: { resData: { code: 400 } },
			});
			const results = await Promise.all(
				Array.from({ length: 20 }, () =>
					repo().changeIf(
						made._id,
						{ resCode: 400 },
						{ code: 200, properties: { resData: { code: 200 } } }
					)
				)
			);
			expect(results.filter(Boolean)).toHaveLength(1);
			expect((await repo().findById(made._id)).code).toBe(200);
		});
	});
}
