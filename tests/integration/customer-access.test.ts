import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

// ISS-0047 and ISS-0052: what a customer may do with other people's transactions and wallet history, through the
// real dispatcher (real routes, real tokens) against a real MongoDB. The handlers' own tests are in
// transactions-controller.test.ts; here the point is what a customer can actually reach.
const DB = `arena_it_customer_access_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("AGENT_ACCOUNT_NAME", "DataArena");

let handleApi: (request: Request) => Promise<Response>;
let User: any, Wallet: any, Transaction: any, WalletHistory: any;
const models = () => [User, Wallet, Transaction, WalletHistory];

beforeAll(async () => {
	({ handleApi } = await import("@/server/http/app"));
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	User = (await import("@/server/models/user.model")).default;
	Wallet = (await import("@/server/models/wallet.model")).default;
	Transaction = (await import("@/server/models/transaction.model")).default;
	WalletHistory = (await import("@/server/models/wallet-history.model"))
		.default;
	for (const m of models()) await m.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const m of models()) await m.deleteMany({});
	const { client } = await import("@/server/lib/cache");
	client.flushAll();
});

let ip = 0;
let n = 0;
const person = (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Acc",
		lastName: `Person${n}`,
		email: `acc${n}@example.test`,
		telephone: `0807600${String(n).padStart(4, "0")}`,
		bvn: `5500${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `AC${n}`,
		...overrides,
	});
};
const agent = () => person({ privilege: "agent", isAdmin: true });
const api = async (
	path: string,
	options: { as?: any; method?: string; json?: unknown } = {}
) => {
	const headers: Record<string, string> = {
		"content-type": "application/json",
		"x-real-ip": `10.7.0.${++ip}`,
	};
	if (options.as)
		headers.Authorization = jwt.sign(
			{ id: String(options.as._id) },
			process.env.ACCESS_TOKEN_SECRET!
		);
	const res = await handleApi(
		new Request(`http://localhost:3100/api/v1${path}`, {
			method: options.method ?? "GET",
			headers,
			body:
				options.json === undefined ? undefined : JSON.stringify(options.json),
		})
	);
	const text = await res.text();
	let body: any = null;
	try {
		body = JSON.parse(text);
	} catch {
		/* not JSON */
	}
	return { status: res.status, text, body };
};

let seq = 0;
const tx = (user: any, extra: object = {}) => {
	seq += 1;
	return Transaction.create({
		user: user._id,
		reference: `ref-${seq}-${Math.random()}`,
		item_id: `ITEM-${seq}`,
		description: `thing ${seq}`,
		amount: 100,
		type: "data",
		status: true,
		code: 200,
		domain: "live",
		properties: { resData: { code: 200 } },
		...extra,
	});
};
// charged, kept as not successful, the provider has not finished: it may still deliver
const pending = (user: any, extra: object = {}) =>
	tx(user, {
		type: "airtime",
		status: false,
		charged: true,
		code: 400,
		amount: 300,
		description: "airtime pending",
		properties: { resData: { code: 400 } },
		...extra,
	});

describe("a customer and somebody else's transactions (ISS-0047)", () => {
	it("cannot list them by naming the person", async () => {
		const ada = await person();
		const bo = await person();
		const secret = await tx(bo, { description: "bo's private purchase" });
		for (const type of ["data", "all", "airtime", "electricity"]) {
			const r = await api(`/transactions?type=${type}&user=${bo._id}`, {
				as: ada,
			});
			expect(r.status, type).toBe(403);
			expect(r.text).not.toContain(String(secret._id));
			expect(r.text).not.toContain("private purchase");
		}
		// their own list is unchanged, and naming themselves is fine
		const mine = await tx(ada);
		let r = await api("/transactions?type=data", { as: ada });
		expect(r.status).toBe(200);
		expect(r.body.data.map((t: any) => t._id)).toEqual([String(mine._id)]);
		r = await api(`/transactions?type=data&user=${ada._id}`, { as: ada });
		expect(r.status).toBe(200);
	});

	it("an agent can still list a person's transactions by naming them", async () => {
		const boss = await agent();
		const bo = await person();
		const t = await tx(bo);
		const r = await api(`/transactions?type=data&user=${bo._id}`, { as: boss });
		expect(r.status).toBe(200);
		expect(r.body.data.map((x: any) => x._id)).toEqual([String(t._id)]);
	});

	it("cannot delete, fail or confirm anyone's transaction, their own included: those are the agent's tools", async () => {
		const ada = await person();
		const bo = await person();
		await Wallet.create({ user: bo._id, wallet_id: "W-BO", available: 100 });
		await Wallet.create({ user: ada._id, wallet_id: "W-ADA", available: 100 });
		const theirs = await pending(bo);
		const mine = await pending(ada);
		const attempts: [string, string, unknown?][] = [];
		for (const t of [theirs, mine]) {
			attempts.push(["PUT", `/transactions/${t._id}`]);
			attempts.push(["PUT", `/transactions/${t._id}/mark-delete`]);
			attempts.push(["PUT", `/transactions/${t._id}/mark-fail`]);
			attempts.push(["PUT", `/transactions/${t._id}/mark-success`]);
			attempts.push(["PUT", "/transactions", { id: [String(t._id)] }]);
			attempts.push([
				"PUT",
				"/transactions/mark-delete",
				{ id: [String(t._id)] },
			]);
			attempts.push([
				"PUT",
				"/transactions/mark-fail",
				{ id: [String(t._id)] },
			]);
			attempts.push([
				"PUT",
				"/transactions/mark-success",
				{ id: [String(t._id)] },
			]);
		}
		for (const [method, path, json] of attempts) {
			const r = await api(path, { as: ada, method, json });
			expect(r.status, `${method} ${path}`).toBe(403);
		}
		// nothing changed, and nobody was refunded
		for (const t of [theirs, mine]) {
			const kept = await Transaction.findById(t._id).lean();
			expect(kept).toMatchObject({ code: 400, charged: true, status: false });
		}
		expect((await Wallet.findOne({ user: ada._id })).available).toBe(100);
		expect((await Wallet.findOne({ user: bo._id })).available).toBe(100);
	});

	it("the agent's own routes still work (delete refunds a charged purchase that never arrived)", async () => {
		const boss = await agent();
		const bo = await person();
		await Wallet.create({ user: bo._id, wallet_id: "W-BO", available: 100 });
		const t = await pending(bo);
		const r = await api(`/transactions/${t._id}`, { as: boss, method: "PUT" });
		expect(r.status, r.text).toBe(200);
		expect(await Transaction.findById(t._id)).toBeNull();
		expect((await Wallet.findOne({ user: bo._id })).available).toBe(400);
	});
});

describe("a customer and somebody else's wallet history (ISS-0052)", () => {
	const entry = (user: any, extra: object = {}) =>
		WalletHistory.create({
			user: user._id,
			domain: "live",
			type: "credit",
			title: "bonus",
			amount: 10,
			...extra,
		});

	it("cannot read it by naming the person", async () => {
		const ada = await person();
		const bo = await person();
		const secret = await entry(bo, { description: "bo's private bonus" });
		for (const type of ["bonus", "commission", "wallet", "referral", "all"]) {
			const r = await api(`/wallet?type=${type}&user=${bo._id}`, { as: ada });
			expect(r.status, type).toBe(403);
			expect(r.text).not.toContain(String(secret._id));
			expect(r.text).not.toContain("private bonus");
		}
	});

	it("reads their own, whether or not they name themselves; an agent may name anyone", async () => {
		const boss = await agent();
		const ada = await person();
		const bo = await person();
		const mine = await entry(ada, { description: "mine" });
		const theirs = await entry(bo, { description: "theirs" });
		let r = await api("/wallet?type=bonus", { as: ada });
		expect(r.status).toBe(200);
		expect(r.body.data.map((e: any) => e._id)).toEqual([String(mine._id)]);
		r = await api(`/wallet?type=bonus&user=${ada._id}`, { as: ada });
		expect(r.status).toBe(200);
		expect(r.body.data.map((e: any) => e._id)).toEqual([String(mine._id)]);
		r = await api(`/wallet?type=bonus&user=${bo._id}`, { as: boss });
		expect(r.status).toBe(200);
		expect(r.body.data.map((e: any) => e._id)).toEqual([String(theirs._id)]);
	});
});
