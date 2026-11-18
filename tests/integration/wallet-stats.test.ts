import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import mongoose from "mongoose";

// ADR 0015, stage 1: the dashboards' numbers (sales summaries, wallet totals, funding by provider) are computed
// in repositories. These tests fix what they answer on a known data set, against a real MongoDB, so the stage 4
// rewrite as SQL has something to be held to.
const DB = `arena_it_wallet_stats_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("MONNIFY_SECRET_KEY", "");
vi.stubEnv("CEBIZ_API_KEY", "");

let controller: typeof import("@/server/modules/wallet/wallet.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any, Transaction: any, WalletHistory: any, PendingHistory: any;
let Wallet: any;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/wallet/wallet.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	User = (await import("@/server/models/user.model")).default;
	Transaction = (await import("@/server/models/transaction.model")).default;
	WalletHistory = (await import("@/server/models/wallet-history.model"))
		.default;
	PendingHistory = (await import("@/server/models/pending-history.model"))
		.default;
	Wallet = (await import("@/server/models/wallet.model")).default;
	for (const m of [User, Transaction, WalletHistory, PendingHistory, Wallet])
		await m.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const m of [User, Transaction, WalletHistory, PendingHistory, Wallet])
		await m.deleteMany({});
});

const call = async (
	handler: (req: any, res: any) => Promise<unknown>,
	req: Record<string, unknown>
) => {
	const res = new ApiResponse();
	await handler(
		{
			body: {},
			params: {},
			query: {},
			method: "GET",
			originalUrl: "/it",
			userAuth: "auth",
			userDomain: "live",
			deviceInfo: { os: "test" },
			headers: {},
			...req,
		},
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};

let n = 0;
const person = (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Stat",
		lastName: `Person${n}`,
		email: `stat${n}@example.test`,
		telephone: `0807200${String(n).padStart(4, "0")}`,
		bvn: `8888${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		privilege: "user",
		referralCode: `ST${n}`,
		...overrides,
	});
};
const as = (u: any, extra: object = {}) => ({
	user: u.toObject(),
	...extra,
});

// the 15th of the current month at noon UTC: the same month and year in every time zone, and not today
const midMonth = () => {
	const now = new Date();
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15, 12));
};
const sale = (user: any, amount: number, extra: object = {}) =>
	Transaction.create({
		user: user._id,
		reference: `r-${Math.random()}`,
		amount,
		status: true,
		code: 200,
		domain: "live",
		createdAt: midMonth(),
		...extra,
	});

describe("sales summary (getWalletStat)", () => {
	it("a customer sees their own completed live sales by month, in total, and none of anyone else's", async () => {
		const ada = await person();
		const bo = await person();
		await sale(ada, 100);
		await sale(ada, 250);
		await sale(bo, 9000);
		const r = await call(controller.getWalletStat, as(ada));
		expect(r.status).toBe(200);
		expect(r.body.data).toMatchObject({ month: 350, total: 350, agent: null });
	});

	it("leaves out sales that failed (status false or code not 200) and sales of the other domain", async () => {
		const ada = await person();
		await sale(ada, 100);
		await sale(ada, 700, { status: false });
		await sale(ada, 800, { code: 400 });
		await sale(ada, 900, { domain: "test" });
		const live = await call(controller.getWalletStat, as(ada));
		expect(live.body.data.total).toBe(100);
		const test = await call(
			controller.getWalletStat,
			as(ada, { userDomain: "test" })
		);
		expect(test.body.data.total).toBe(900);
	});

	it("an agent sees everyone's sales in the headline numbers, and their own again under `agent`", async () => {
		const boss = await person({ privilege: "agent", isAdmin: true });
		const ada = await person();
		await sale(boss, 40);
		await sale(ada, 100);
		// the test domain's and failed sales are not part of the live headline either
		await sale(ada, 5000, { domain: "test" });
		await sale(ada, 6000, { status: false });
		await sale(ada, 7000, { code: 400 });
		const r = await call(controller.getWalletStat, as(boss));
		expect(r.body.data).toMatchObject({ month: 140, total: 140 });
		expect(r.body.data.agent).toMatchObject({ month: 40, total: 40 });
	});

	it("sales older than this month count in the total but not in the month", async () => {
		const ada = await person();
		await sale(ada, 100);
		const now = new Date();
		await sale(ada, 500, {
			createdAt: new Date(Date.UTC(now.getUTCFullYear() - 1, 5, 15, 12)),
		});
		const r = await call(controller.getWalletStat, as(ada));
		expect(r.body.data).toMatchObject({ month: 100, total: 600 });
	});

	it("counts today's completed sales: a customer's own, an agent's everyone's", async () => {
		const boss = await person({ privilege: "agent", isAdmin: true });
		const ada = await person();
		const bo = await person();
		await sale(ada, 10, { createdAt: new Date() });
		await sale(ada, 10, { createdAt: new Date() });
		await sale(bo, 10, { createdAt: new Date() });
		await sale(ada, 10); // the 15th: not today (unless today is the 15th, handled below)
		const today = new Date().getUTCDate() === 15;
		const mine = await call(controller.getWalletStat, as(ada));
		expect(mine.body.data.dayCount).toBe(today ? 3 : 2);
		const all = await call(controller.getWalletStat, as(boss));
		expect(all.body.data.dayCount).toBe(today ? 4 : 3);
	});
});

describe("the person's wallet details (getWalletUser)", () => {
	const wallet = (u: any) =>
		Wallet.create({ user: u._id, wallet_id: String(u.telephone).slice(-10) });
	const entry = (u: any, extra: object) =>
		WalletHistory.create({ user: u._id, domain: "live", amount: 0, ...extra });

	it("adds up what was spent on purchases and what came in as commission, top-ups and bonus, per domain", async () => {
		const ada = await person();
		const bo = await person();
		await wallet(ada);
		await entry(ada, {
			type: "debit",
			title: "wallet",
			usage: "data",
			amount: 100,
		});
		await entry(ada, {
			type: "debit",
			title: "wallet",
			usage: "airtime",
			amount: 50,
		});
		// a transfer between wallets is not a purchase
		await entry(ada, {
			type: "debit",
			title: "wallet",
			usage: "wallet",
			amount: 999,
		});
		await entry(ada, { type: "credit", title: "commission", amount: 7 });
		await entry(ada, { type: "credit", title: "commission", amount: 3 });
		await entry(ada, { type: "credit", title: "wallet", amount: 1000 });
		await entry(ada, { type: "credit", title: "bonus", amount: 20 });
		// someone else's, and the other domain's
		await entry(bo, { type: "credit", title: "bonus", amount: 5000 });
		await entry(ada, {
			type: "credit",
			title: "bonus",
			amount: 4000,
			domain: "test",
		});
		const r = await call(controller.getWalletUser, as(ada));
		expect(r.status).toBe(200);
		expect(r.body.data).toMatchObject({
			purchase: 150,
			commissionTotal: 10,
			walletTotal: 1000,
			bonusTotal: 20,
		});
		const test = await call(
			controller.getWalletUser,
			as(ada, { userDomain: "test" })
		);
		expect(test.body.data).toMatchObject({
			purchase: 0,
			commissionTotal: 0,
			walletTotal: 0,
			bonusTotal: 4000,
		});
	});

	it("shows the wallet with the pin hidden (true or false only), and the person's sales summary", async () => {
		const ada = await person();
		const w = await wallet(ada);
		await Wallet.findByIdAndUpdate(w._id, {
			wallet_pin: "hashed",
			available: 55,
		});
		await sale(ada, 100);
		await sale(ada, 20);
		const r = await call(controller.getWalletUser, as(ada));
		expect(r.body.data).toMatchObject({ wallet_pin: true, available: 55 });
		expect(r.body.data.transactions).toMatchObject({ month: 120, total: 120 });
		expect(r.body.data.transactions.agent).toBeNull();
	});
});

describe("funding by provider (getWalletProviderStat)", () => {
	// 10 March 2025: month 3, day of the year 69, week 10 (weeks start on Sunday; 9 March is a Sunday)
	const march10 = new Date("2025-03-10T12:00:00Z");
	const funding = (provider: string, amount: number, extra: object = {}) =>
		PendingHistory.create({
			data: {},
			amount,
			provider,
			domain: "live",
			action: "approved",
			createdAt: march10,
			...extra,
		});
	const stat = async (year = "2025") =>
		(
			await call(
				controller.getWalletProviderStat,
				as(await person({ privilege: "agent" }), { query: { year } })
			)
		).body.data;

	it("answers 12 months, 52 weeks and 366 days of zeroes when there is nothing", async () => {
		const data = await stat();
		expect(data.monthly).toHaveLength(12);
		expect(data.weekly).toHaveLength(52);
		expect(data.daily).toHaveLength(366);
		expect(data.monthly[2]).toEqual({
			month: 3,
			monnifyCount: 0,
			monnifyTotal: 0,
			flutterCount: 0,
			flutterTotal: 0,
			paystackCount: 0,
			paystackTotal: 0,
			budpayCount: 0,
			budpayTotal: 0,
			manualCount: 0,
			manualTotal: 0,
		});
	});

	it("puts each provider's approved live fundings in the right month, week and day, with the count", async () => {
		await funding("paystack", 1000);
		await funding("paystack", 500);
		await funding("monnify", 200);
		await funding("flutterwave", 300);
		await funding("budpay", 40);
		await funding("manual", 60);
		const data = await stat();
		expect(data.monthly[2]).toMatchObject({
			paystackCount: 2,
			paystackTotal: 1500,
			monnifyCount: 1,
			monnifyTotal: 200,
			flutterCount: 1,
			flutterTotal: 300,
			budpayCount: 1,
			budpayTotal: 40,
			manualCount: 1,
			manualTotal: 60,
		});
		expect(data.weekly[9]).toMatchObject({ week: 10, paystackTotal: 1500 });
		expect(data.daily[68]).toMatchObject({ day: 69, paystackTotal: 1500 });
		expect(data.monthly[3].paystackTotal).toBe(0); // April has nothing
		expect(data.daily[69].paystackTotal).toBe(0);
	});

	it("leaves out fundings that are declined or pending, test-domain ones, other providers' and other years'", async () => {
		await funding("paystack", 100);
		await funding("paystack", 7000, { action: "declined" });
		await funding("paystack", 7000, { action: "pending" });
		await funding("paystack", 7000, { domain: "test" });
		await funding("somebody-else", 7000);
		await funding("paystack", 7000, {
			createdAt: new Date("2024-03-10T12:00:00Z"),
		});
		const data = await stat();
		expect(data.monthly[2]).toMatchObject({
			paystackCount: 1,
			paystackTotal: 100,
		});
		const last = await stat("2024");
		expect(last.monthly[2]).toMatchObject({
			paystackCount: 1,
			paystackTotal: 7000,
		});
	});

	it("defaults to the current year", async () => {
		const now = new Date();
		await funding("monnify", 123, {
			createdAt: new Date(
				Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15, 12)
			),
		});
		const boss = await person({ privilege: "agent" });
		const r = await call(controller.getWalletProviderStat, as(boss));
		const total = r.body.data.monthly.reduce(
			(sum: number, m: any) => sum + m.monnifyTotal,
			0
		);
		expect(total).toBe(123);
	});
});
