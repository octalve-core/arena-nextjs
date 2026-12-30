import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import { dataModel } from "../support/data";

// The sales report (ISS-0073): one day, month or year of completed live purchases, through the real API and database.
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");

let app: typeof import("@/server/http/app");
let User: any, Transaction: any;
let boss: any, buyer: any;

beforeAll(async () => {
	app = await import("@/server/http/app");
	User = await dataModel("user");
	Transaction = await dataModel("transaction");
});
let n = 0;
const person = (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Tola",
		lastName: `Buyer${n}`,
		email: `buyer${n}@example.test`,
		telephone: `0807800${String(n).padStart(4, "0")}`,
		bvn: `4700${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `SR${n}`,
		...overrides,
	});
};
beforeEach(async () => {
	await Transaction.deleteMany({});
	await User.deleteMany({});
	boss = await person({ privilege: "agent" });
	buyer = await person();
});
const sale = (createdAt: string, overrides: object = {}) => {
	n += 1;
	return Transaction.create({
		user: buyer._id,
		reference: `ref-${n}`,
		item_id: `ITEM-${n}`,
		description: `thing ${n}`,
		amount: 100,
		profit: 7.5,
		type: "data",
		status: true,
		statusText: "successful",
		code: 200,
		domain: "live",
		createdAt: new Date(createdAt),
		...overrides,
	});
};
const report = async (query: string, as: any = boss) => {
	const res = await app.handleApi(
		new Request(
			`http://localhost:3100${app.API_BASE}/transactions/sales-report?${query}`,
			{
				headers: {
					"x-real-ip": `10.9.0.${(++n % 250) + 1}`,
					Authorization: jwt.sign(
						{ id: String(as._id) },
						process.env.ACCESS_TOKEN_SECRET!
					),
				},
			}
		)
	);
	return { status: res.status, body: (await res.json()) as any };
};

describe("what is counted", () => {
	it("a day runs from midnight to midnight in Nigeria (UTC+1), the last moment in and the next out", async () => {
		await sale("2026-12-29T22:59:59.999Z"); // 23:59:59 on the 29th
		await sale("2026-12-29T23:00:00.000Z", { amount: 1 }); // midnight, the 30th
		await sale("2026-12-30T22:59:59.999Z", { amount: 2 }); // 23:59:59 on the 30th
		await sale("2026-12-30T23:00:00.000Z"); // the 31st
		const { body } = await report("period=day&date=2026-12-30");
		expect(body.summary).toMatchObject({ count: 2, amount: 3 });
		expect(body.data.map((t: any) => t.amount)).toEqual([2, 1]); // newest first
	});

	it("a month and a year, at the turn of the year", async () => {
		await sale("2025-12-31T22:30:00.000Z", { amount: 10 }); // still 2025
		await sale("2025-12-31T23:30:00.000Z", { amount: 20 }); // already 2026
		await sale("2026-06-15T12:00:00.000Z", { amount: 40 });
		const amount = async (q: string) => (await report(q)).body.summary.amount;
		expect(await amount("period=year&date=2025")).toBe(10);
		expect(await amount("period=year&date=2026")).toBe(60);
		expect(await amount("period=month&date=2025-12")).toBe(10);
		expect(await amount("period=month&date=2026-01")).toBe(20);
	});

	it("only completed live sales: not pending, failed, refunded or test ones", async () => {
		const at = "2026-12-30T10:00:00.000Z";
		await sale(at);
		await sale(at, { code: 400, status: true });
		await sale(at, { code: 300, status: false });
		await sale(at, { code: 200, status: false });
		await sale(at, { domain: "test" });
		const { body } = await report("period=day&date=2026-12-30");
		expect(body.summary.count).toBe(1);
		expect(body.data).toHaveLength(1);
		expect(body.paginate.total).toBe(1);
	});

	it("splits by product, the largest first, and the parts add up to the whole to the kobo", async () => {
		const at = "2026-12-30T10:00:00.000Z";
		for (let i = 0; i < 3; i++) await sale(at, { amount: 0.1, profit: 0.1 });
		await sale(at, { type: "cables", amount: 2500.55, profit: 25.05 });
		const { summary } = (await report("period=day&date=2026-12-30")).body;
		expect(summary.byType).toEqual([
			{ type: "cables", count: 1, amount: 2500.55, profit: 25.05 },
			{ type: "data", count: 3, amount: 0.3, profit: 0.3 },
		]);
		expect(summary).toMatchObject({ count: 4, amount: 2500.85, profit: 25.35 });
	});

	it("agrees with the statistics screen for the same day", async () => {
		await sale("2026-12-29T23:30:00.000Z", { amount: 15 });
		await sale("2026-12-30T21:00:00.000Z", { amount: 30 });
		const { transactionRepository } =
			await import("@/server/repositories/transaction.repository");
		const { daily } = await transactionRepository.periodTotals({});
		expect(daily).toEqual([
			{ _id: { day: 364, year: 2026 }, total: 45, count: 2 },
		]);
		expect(
			(await report("period=day&date=2026-12-30")).body.summary.amount
		).toBe(45);
	});
});

describe("the list", () => {
	it("comes a page at a time while the totals stay the whole period's, with the buyer and no secret", async () => {
		for (let i = 0; i < 12; i++) await sale(`2026-12-30T0${i % 9}:00:00.000Z`);
		const { body } = await report("period=day&date=2026-12-30&page=2&limit=5");
		expect(body.data).toHaveLength(5);
		expect(body.paginate).toMatchObject({ total: 12, page: 2, next: true });
		expect(body.summary.count).toBe(12);
		expect(body.data[0].user.firstName).toBe("Tola");
		for (const secret of ["password", "bvn", "token"])
			expect(body.data[0].user).not.toHaveProperty(secret);
		expect(body.data[0].profit).toBe(7.5);
	});

	it("is empty, with totals of nothing, when nothing was sold", async () => {
		const { status, body } = await report("period=year&date=2024");
		expect(status).toBe(200);
		expect(body.data).toEqual([]);
		expect(body.summary).toMatchObject({
			count: 0,
			amount: 0,
			profit: 0,
			byType: [],
		});
	});
});

describe("who and what is refused", () => {
	it("a customer, however much they bought", async () => {
		expect((await report("period=day&date=2026-12-30", buyer)).status).toBe(
			403
		);
	});

	it("a period or a date that is not one", async () => {
		for (const query of [
			"",
			"period=week&date=2026-12-30",
			"period=day",
			"period=day&date=2026-02-30",
			"period=day&date=2026-13-01",
			"period=day&date=30/12/2026",
			"period=month&date=2026-12-30",
			"period=year&date=26",
			"period=day&date=2026-12-30&limit=5000",
			"period=day&date=2026-12-30&page=0",
			"period=day&date=2026-12-30&date=2026-12-31",
			"period[a]=day&date=2026-12-30",
		])
			expect((await report(query)).status, query).toBe(400);
	});
});
