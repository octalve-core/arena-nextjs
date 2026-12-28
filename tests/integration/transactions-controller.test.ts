import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import moment from "moment";
import { dataModel } from "../support/data";
import { ObjectId } from "../support/object-id";

// ADR 0015, stage 1: the transactions module reads and changes transactions through repositories. These tests
// drive the real controllers against a real MongoDB, and were written (and passed) BEFORE the move, so they
// fix what the module answers today: the lists and their filters, the agent's actions on pending
// transactions, the statistics, and the reseller webhook.
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("PROVIDER_API_KEY", "it-provider-key");

const axiosPost = vi.fn();
vi.mock("axios", () => ({
	default: { post: (...args: unknown[]) => axiosPost(...args) },
}));

let controller: typeof import("@/server/modules/transactions/transactions.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let hmacSha512: typeof import("@/server/lib/webhook").hmacSha512;
let User: any, Transaction: any, Wallet: any, History: any;
let Apikey: any, Webhook: any;
const models = () => [User, Transaction, Wallet, History, Apikey, Webhook];

beforeAll(async () => {
	controller =
		await import("@/server/modules/transactions/transactions.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	({ hmacSha512 } = await import("@/server/lib/webhook"));
	User = await dataModel("user");
	Transaction = await dataModel("transaction");
	Wallet = await dataModel("wallet");
	History = await dataModel("wallet-history");
	Apikey = await dataModel("apikey");
	Webhook = await dataModel("webhook");
	for (const m of models()) await m.init();
});
afterAll(async () => {});
beforeEach(async () => {
	for (const m of models()) await m.deleteMany({});
	axiosPost.mockReset();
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
		firstName: "Tx",
		lastName: `Person${n}`,
		email: `tx${n}@example.test`,
		telephone: `0807300${String(n).padStart(4, "0")}`,
		bvn: `7777${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		privilege: "user",
		referralCode: `TX${n}`,
		...overrides,
	});
};
const agent = () => person({ privilege: "agent", isAdmin: true });
const as = (u: any, extra: object = {}) => ({ user: u.toObject(), ...extra });
const ids = (r: { body: any }) =>
	(r.body.data as any[]).map(t => String(t._id)).sort();
const idsOf = (...ts: any[]) => ts.map(t => String(t._id)).sort();
const walletOf = (u: any) => Wallet.findOne({ user: u._id }).lean();
const stored = (t: any) => Transaction.findById(t._id).lean();

let seq = 0;
const tx = (user: any, extra: object = {}) => {
	seq += 1;
	return Transaction.create({
		user: user._id,
		reference: `ref-${seq}-${Math.random()}`,
		item_id: `ITEM-${seq}`,
		description: `thing ${seq}`,
		amount: 100,
		profit: 7,
		type: "data",
		status: true,
		code: 200,
		domain: "live",
		properties: { resData: { code: 200 } },
		...extra,
	});
};
// a purchase the provider accepted but has not finished: charged, kept as not successful, answer code 400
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

describe("the transactions list (getTransactions)", () => {
	it("refuses a type it does not know", async () => {
		const ada = await person();
		const r = await call(controller.getTransactions, {
			...as(ada),
			query: { type: "crypto" },
		});
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("Transaction type not found");
	});

	it("`all` for a customer: their own transactions of the request's domain, without the profit, newest first", async () => {
		const ada = await person();
		const bo = await person();
		const old = await tx(ada, { createdAt: new Date("2024-01-01") });
		const recent = await tx(ada, { createdAt: new Date("2024-06-01") });
		await tx(ada, { domain: "test" });
		await tx(bo);
		const r = await call(controller.getTransactions, {
			...as(ada),
			query: { type: "all" },
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("all transaction successfully retrieved");
		expect(r.body.data.map((t: any) => String(t._id))).toEqual([
			String(recent._id),
			String(old._id),
		]);
		expect(r.body.data[0].profit).toBeUndefined();
		expect(r.body.data[0].user).toMatchObject({
			firstName: "Tx",
			email: ada.email,
		});
		expect(r.body.data[0].user.password).toBeUndefined();
		expect(r.body.paginate).toMatchObject({
			total: 2,
			result: 2,
			page: 1,
			limit: 400,
		});
	});

	it("`all` for an agent: everyone's transactions of the domain, with the profit, up to 1000 by default", async () => {
		const boss = await agent();
		const ada = await person();
		const bo = await person();
		const a = await tx(ada);
		const b = await tx(bo);
		await tx(bo, { domain: "test" });
		const r = await call(controller.getTransactions, {
			...as(boss),
			query: { type: "all" },
		});
		expect(ids(r)).toEqual(idsOf(a, b));
		expect(r.body.data[0].profit).toBe(7);
		expect(r.body.paginate.limit).toBe(1000);
	});

	it("a type other than `all` lists the person's own transactions of that type, 200 by default", async () => {
		const ada = await person();
		const bo = await person();
		const data = await tx(ada, { type: "data" });
		await tx(ada, { type: "airtime" });
		await tx(bo, { type: "data" });
		const r = await call(controller.getTransactions, {
			...as(ada),
			query: { type: "data" },
		});
		expect(ids(r)).toEqual(idsOf(data));
		expect(r.body.paginate.limit).toBe(200);
		expect(r.body.msg).toBe("data transaction successfully retrieved");
	});

	it("an explicit limit and page are honoured, and the total is the whole match", async () => {
		const ada = await person();
		for (let i = 0; i < 5; i++)
			await tx(ada, { createdAt: new Date(Date.UTC(2024, 0, 10 + i)) });
		const r = await call(controller.getTransactions, {
			...as(ada),
			query: { type: "all", limit: "2", page: "2" },
		});
		expect(r.body.data).toHaveLength(2);
		expect(r.body.paginate).toMatchObject({
			total: 5,
			page: 2,
			limit: 2,
			result: 2,
			next: true,
			prev: true,
			nextPage: 3,
			prevPage: 1,
		});
		const dates = r.body.data.map((t: any) => t.createdAt.slice(0, 10));
		expect(dates).toEqual(["2024-01-12", "2024-01-11"]);
	});

	it("`sort` in the request replaces the default order", async () => {
		const ada = await person();
		const small = await tx(ada, {
			amount: 5,
			createdAt: new Date("2024-06-01"),
		});
		const large = await tx(ada, {
			amount: 50,
			createdAt: new Date("2024-01-01"),
		});
		const r = await call(controller.getTransactions, {
			...as(ada),
			query: { type: "all", sort: "-amount" },
		});
		expect(r.body.data.map((t: any) => String(t._id))).toEqual([
			String(large._id),
			String(small._id),
		]);
	});

	it("filters by category, case, network, status and the search words", async () => {
		const ada = await person();
		const mtn = await tx(ada, {
			transactionType: "Data Share",
			properties: { network: "MTN", resData: { code: 200 } },
			item_id: "ABC-111",
			description: "gift",
		});
		const glo = await tx(ada, {
			transactionType: "Data Gifting",
			properties: { network: "GLO", resData: { code: 200 } },
			item_id: "XYZ-222",
			description: "monthly bundle",
			code: 300,
			status: false,
			type: "data",
		});
		const query = (q: object) => ({
			...as(ada),
			query: { type: "all", ...q },
		});
		let r = await call(
			controller.getTransactions,
			query({ category: "share" })
		);
		expect(ids(r)).toEqual(idsOf(mtn));
		r = await call(controller.getTransactions, query({ network: "glo" }));
		expect(ids(r)).toEqual(idsOf(glo));
		r = await call(controller.getTransactions, query({ status: "300" }));
		expect(ids(r)).toEqual(idsOf(glo));
		r = await call(controller.getTransactions, query({ search: "abc-1" }));
		expect(ids(r)).toEqual(idsOf(mtn));
		r = await call(controller.getTransactions, query({ search: "bundle" }));
		expect(ids(r)).toEqual(idsOf(glo));
		r = await call(
			controller.getTransactions,
			query({ search: mtn.reference.slice(0, 8) })
		);
		expect(ids(r)).toEqual(idsOf(mtn, glo).filter(i => i === String(mtn._id)));
		// a status that is not a number is not a filter
		r = await call(controller.getTransactions, query({ status: "abc" }));
		expect(ids(r)).toEqual(idsOf(mtn, glo));
		// the case filter replaces the type
		await tx(ada, { type: "cables" });
		r = await call(controller.getTransactions, query({ caseType: "cab" }));
		expect(r.body.data).toHaveLength(1);
		expect(r.body.data[0].type).toBe("cables");
	});

	it("`streamline` keeps this day, week or month; anything else is ignored", async () => {
		const ada = await person();
		const today = await tx(ada);
		const longAgo = await tx(ada, { createdAt: new Date("2020-03-01") });
		const q = (streamline: string) => ({
			...as(ada),
			query: { type: "all", streamline },
		});
		for (const unit of ["day", "week", "month"]) {
			const r = await call(controller.getTransactions, q(unit));
			expect(ids(r), unit).toEqual(idsOf(today));
		}
		const r = await call(controller.getTransactions, q("year"));
		expect(ids(r)).toEqual(idsOf(today, longAgo));
	});

	it("a `user` that is not an id, or does not exist, is answered 404", async () => {
		const boss = await agent();
		let r = await call(controller.getTransactions, {
			...as(boss),
			query: { type: "data", user: "nope" },
		});
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("User not found");
		r = await call(controller.getTransactions, {
			...as(boss),
			query: { type: "data", user: String(new ObjectId()) },
		});
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("User not found");
	});

	it("ISS-0047: a customer cannot list someone else's transactions by naming them", async () => {
		const ada = await person();
		const bo = await person();
		const boDone = await tx(bo, { type: "data" });
		await tx(ada, { type: "data" });
		for (const type of ["data", "all", "airtime"]) {
			const r = await call(controller.getTransactions, {
				...as(ada),
				query: { type, user: String(bo._id) },
			});
			expect(r.status, type).toBe(403);
			expect(r.body.error[0]).toMatchObject({
				msg: "Only an agent can list another person's transactions",
				param: "user",
			});
			expect(JSON.stringify(r.body)).not.toContain(String(boDone._id));
		}
	});

	it("a customer may still name themselves, and an agent may name anyone", async () => {
		const boss = await agent();
		const ada = await person();
		const bo = await person();
		const mine = await tx(ada, { type: "data" });
		const boDone = await tx(bo, { type: "data" });
		let r = await call(controller.getTransactions, {
			...as(ada),
			query: { type: "data", user: String(ada._id) },
		});
		expect(r.status).toBe(200);
		expect(ids(r)).toEqual(idsOf(mine));
		r = await call(controller.getTransactions, {
			...as(boss),
			query: { type: "data", user: String(bo._id) },
		});
		expect(r.status).toBe(200);
		expect(ids(r)).toEqual(idsOf(boDone));
	});
});

describe("the agent's data profit list (getDataTransactions)", () => {
	it("lists the delivered data sales of everyone in the domain, with the profit for an agent", async () => {
		const boss = await agent();
		const ada = await person();
		const a = await tx(ada, { type: "data" });
		const b = await tx(boss, { type: "data" });
		await tx(ada, { type: "airtime" });
		await tx(ada, { type: "data", status: false, code: 300 });
		await tx(ada, { type: "data", code: 300 }); // completed, but not delivered
		await tx(ada, { type: "data", domain: "test" });
		const r = await call(controller.getDataTransactions, as(boss));
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Data profit transaction successfully retrieved");
		expect(ids(r)).toEqual(idsOf(a, b));
		expect(r.body.data[0].profit).toBe(7);
		expect(r.body.paginate).toMatchObject({ total: 2, limit: 300 });
	});

	it("`all` lists only the person's own transactions, whatever their type or outcome", async () => {
		const boss = await agent();
		const ada = await person();
		const mine = await tx(boss, { type: "airtime", status: false, code: 300 });
		await tx(ada);
		const r = await call(controller.getDataTransactions, {
			...as(boss),
			query: { type: "all" },
		});
		expect(r.body.msg).toBe(" transaction successfully retrieved");
		expect(ids(r)).toEqual(idsOf(mine));
	});

	it("a customer's copy has no profit", async () => {
		const ada = await person();
		await tx(ada);
		const r = await call(controller.getDataTransactions, as(ada));
		expect(r.body.data[0].profit).toBeUndefined();
	});

	it("filters by category, network, search, and a status that replaces `200`", async () => {
		const boss = await agent();
		const ada = await person();
		const mtn = await tx(ada, {
			transactionType: "Data Share",
			properties: { network: "MTN", resData: { code: 200 } },
			description: "findme",
		});
		const glo = await tx(ada, {
			transactionType: "Data Gifting",
			properties: { network: "GLO", resData: { code: 200 } },
		});
		const q = (query: object) => ({ ...as(boss), query });
		let r = await call(controller.getDataTransactions, q({ category: "gift" }));
		expect(ids(r)).toEqual(idsOf(glo));
		r = await call(controller.getDataTransactions, q({ network: "mtn" }));
		expect(ids(r)).toEqual(idsOf(mtn));
		r = await call(controller.getDataTransactions, q({ search: "FINDME" }));
		expect(ids(r)).toEqual(idsOf(mtn));
		// the status replaces the `200` but the list still asks for completed (status true) sales
		const odd = await tx(ada, { code: 300, status: true });
		await tx(ada, { code: 300, status: false });
		r = await call(controller.getDataTransactions, q({ status: "300" }));
		expect(ids(r)).toEqual(idsOf(odd));
		r = await call(controller.getDataTransactions, q({ caseType: "airt" }));
		expect(r.body.data).toHaveLength(0);
	});

	it("`streamline` takes a preset or a calendar day", async () => {
		const boss = await agent();
		const ada = await person();
		const today = await tx(ada);
		const day = await tx(ada, { createdAt: new Date("2024-03-05T12:00:00Z") });
		await tx(ada, { createdAt: new Date("2024-03-09T12:00:00Z") });
		const q = (streamline: string) => ({ ...as(boss), query: { streamline } });
		let r = await call(controller.getDataTransactions, q("day"));
		expect(ids(r)).toEqual(idsOf(today));
		r = await call(controller.getDataTransactions, q("2024-03-05"));
		expect(ids(r)).toEqual(idsOf(day));
		r = await call(controller.getDataTransactions, q("not a date"));
		expect(r.body.data).toHaveLength(3);
	});
});

describe("an agent deletes a transaction (deleteTransaction)", () => {
	const del = (who: any, id: unknown, extra: object = {}) =>
		call(controller.deleteTransaction, {
			...as(who),
			method: "PUT",
			params: { id: String(id) },
			...extra,
		});

	beforeEach(async () => {
		// the owner's wallet, for the refunds
		const owner = await person({
			email: "owner@example.test",
			telephone: "08073999999",
			bvn: "70000000001",
		});
		await Wallet.create({
			user: owner._id,
			wallet_id: "W-OWNER",
			available: 1000,
		});
		(globalThis as any).__owner = owner;
	});
	const owner = () => (globalThis as any).__owner;

	it("is not available on the test channel", async () => {
		const boss = await agent();
		const t = await pending(owner());
		const r = await del(boss, t._id, { userDomain: "test" });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe(
			"This service is not available for test channel"
		);
		expect(await stored(t)).not.toBeNull();
	});

	it("answers 400 for an id that is not one, and 404 for one that is nobody's", async () => {
		const boss = await agent();
		let r = await del(boss, "nope");
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Transaction not found");
		r = await del(boss, new ObjectId());
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("Transaction not found");
	});

	it("deletes one that was charged and never delivered, and gives the money back", async () => {
		const boss = await agent();
		const t = await pending(owner());
		const r = await del(boss, t._id);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"Transaction, airtime pending deleted successfully"
		);
		expect(await stored(t)).toBeNull();
		expect((await walletOf(owner())).available).toBe(1300);
	});

	it("deletes one that was never charged without moving money", async () => {
		const boss = await agent();
		const t = await pending(owner(), { charged: false });
		const r = await del(boss, t._id);
		expect(r.status).toBe(200);
		expect(await stored(t)).toBeNull();
		expect((await walletOf(owner())).available).toBe(1000);
	});

	it("keeps a delivered transaction, and deletes (without a refund) a successful one the provider did not deliver", async () => {
		const boss = await agent();
		const delivered = await tx(owner());
		let r = await del(boss, delivered._id);
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe(
			"Transaction was a successful transaction and therefore cannot be deleted"
		);
		expect(await stored(delivered)).not.toBeNull();
		const odd = await tx(owner(), { properties: { resData: { code: 300 } } });
		r = await del(boss, odd._id);
		expect(r.status).toBe(200);
		expect(await stored(odd)).toBeNull();
		expect((await walletOf(owner())).available).toBe(1000);
	});

	it("a customer cannot delete a successful transaction", async () => {
		const ada = await person();
		const mine = await tx(ada);
		const r = await del(ada, mine._id);
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe(
			"Transaction was a successful transaction and therefore cannot be deleted"
		);
		expect(await stored(mine)).not.toBeNull();
	});

	it("ISS-0047: a customer may delete their own transaction (and is refused anyone else's, as if it did not exist)", async () => {
		const ada = await person();
		await Wallet.create({ user: ada._id, wallet_id: "W-ADA2", available: 100 });
		const theirs = await pending(owner());
		let r = await del(ada, theirs._id);
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("Transaction not found");
		// the record is kept and nobody was refunded
		expect(await stored(theirs)).not.toBeNull();
		expect((await walletOf(owner())).available).toBe(1000);
		const mine = await pending(ada);
		r = await del(ada, mine._id);
		expect(r.status).toBe(200);
		expect(await stored(mine)).toBeNull();
		expect((await walletOf(ada)).available).toBe(400);
	});
});

describe("an agent deletes several (deleteMultipleTransaction)", () => {
	const delMany = (who: any, id: unknown, extra: object = {}) =>
		call(controller.deleteMultipleTransaction, {
			...as(who),
			method: "PUT",
			body: { id },
			...extra,
		});

	it("needs a non-empty list", async () => {
		const boss = await agent();
		for (const id of [undefined, "x", []]) {
			const r = await delMany(boss, id);
			expect(r.status).toBe(404);
			expect(r.body.error[0].msg).toBe("Transaction id(s) not found");
		}
		const r = await delMany(boss, ["x"], { userDomain: "test" });
		expect(r.status).toBe(400);
	});

	it("an agent deletes anything not delivered, refunds what was charged and never delivered, and skips what is not an id", async () => {
		const boss = await agent();
		const ada = await person();
		await Wallet.create({ user: ada._id, wallet_id: "W-ADA", available: 500 });
		const charged = await pending(ada);
		const free = await pending(ada, { charged: false });
		const delivered = await tx(ada);
		const odd = await tx(ada, { properties: { resData: { code: 300 } } });
		const r = await delMany(boss, [
			"nope",
			String(new ObjectId()),
			String(charged._id),
			String(free._id),
			String(delivered._id),
			String(odd._id),
		]);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"3 of 6 transactions deleted. The others are already settled, no longer there or still with the provider"
		);
		expect(await stored(charged)).toBeNull();
		expect(await stored(free)).toBeNull();
		expect(await stored(odd)).toBeNull();
		expect(await stored(delivered)).not.toBeNull();
		expect((await walletOf(ada)).available).toBe(800);
	});

	it("ISS-0086: says so when all were done, and refuses when none was", async () => {
		const boss = await agent();
		const ada = await person();
		await Wallet.create({ user: ada._id, wallet_id: "W-ADA", available: 500 });
		const asked = await pending(ada, {
			properties: {
				resData: { code: 400 },
				inFlightUntil: Date.now() + 60_000,
			},
		});
		for (const action of [
			controller.deleteMultipleTransaction,
			controller.failedMultipleTransaction,
			controller.successMultipleTransaction,
		]) {
			const send = (id: unknown[]) =>
				call(action, { ...as(boss), method: "PUT", body: { id } });
			const none = await send([String(asked._id)]);
			expect(none.status).toBe(400);
			expect(none.body.error[0].msg).toContain("No transaction was");
			const all = await send([String((await pending(ada))._id)]);
			expect(all.status).toBe(200);
			expect(all.body.msg).toMatch(/successfully$/);
		}
		expect(await stored(asked)).toMatchObject({ code: 400, charged: true });
	});

	it("a customer deletes only their own", async () => {
		const ada = await person();
		const bo = await person();
		const mine = await pending(ada, { charged: false });
		const theirs = await pending(bo, { charged: false });
		const r = await delMany(ada, [String(mine._id), String(theirs._id)]);
		expect(r.status).toBe(200);
		expect(await stored(mine)).toBeNull();
		expect(await stored(theirs)).not.toBeNull();
	});
});

describe("an agent fails a pending transaction (failTransaction)", () => {
	const fail = (who: any, id: unknown, extra: object = {}) =>
		call(controller.failTransaction, {
			...as(who),
			method: "PUT",
			params: { id: String(id) },
			...extra,
		});
	let ada: any;
	beforeEach(async () => {
		ada = await person();
		await Wallet.create({ user: ada._id, wallet_id: "W-ADA", available: 1000 });
	});

	it("refuses the test channel, a bad id and a missing one", async () => {
		const boss = await agent();
		let r = await fail(boss, "x", { userDomain: "test" });
		expect(r.status).toBe(400);
		r = await fail(boss, "nope");
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Transaction not found");
		r = await fail(boss, new ObjectId());
		expect(r.status).toBe(404);
	});

	it("fails a pending one: the record changes and the person who paid gets the money back", async () => {
		const boss = await agent();
		const t = await pending(ada);
		const r = await fail(boss, t._id);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Transaction, airtime pending failed successfully");
		expect(await stored(t)).toMatchObject({
			status: false,
			charged: false,
			statusText: "failed",
			code: 300,
			case: "manual",
			properties: { resData: { code: 300 } },
		});
		expect((await walletOf(ada)).available).toBe(1300);
	});

	it("one that was refunded already changes only the record", async () => {
		const boss = await agent();
		const t = await pending(ada, { charged: false });
		const r = await fail(boss, t._id);
		expect(r.status).toBe(200);
		expect((await stored(t)).code).toBe(300);
		expect((await walletOf(ada)).available).toBe(1000);
	});

	it("says why a transaction that is not pending cannot be failed, and does not touch it", async () => {
		const boss = await agent();
		const done = await tx(ada);
		let r = await fail(boss, done._id);
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe(
			"Transaction was not a pending transaction"
		);
		const failed = await tx(ada, {
			status: false,
			code: 300,
			properties: { resData: { code: 300 } },
		});
		r = await fail(boss, failed._id);
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe(
			"Transaction was not a successful transaction"
		);
		expect(await stored(done)).toMatchObject({ code: 200, status: true });
		expect((await walletOf(ada)).available).toBe(1000);
	});

	it("ISS-0047: a customer cannot fail someone else's transaction; their own passes the ownership check", async () => {
		const bo = await person();
		await Wallet.create({ user: bo._id, wallet_id: "W-BO", available: 50 });
		const boT = await pending(bo);
		let r = await fail(ada, boT._id);
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("Transaction not found");
		// nothing changed, nobody was refunded
		expect(await stored(boT)).toMatchObject({ code: 400, charged: true });
		expect((await walletOf(bo)).available).toBe(50);
		const mine = await pending(ada);
		r = await fail(ada, mine._id);
		expect(r.status).toBe(200);
	});
});

describe("an agent fails several (failedMultipleTransaction)", () => {
	it("fails the pending ones, leaves the others, ignores what is not an id", async () => {
		const boss = await agent();
		const ada = await person();
		await Wallet.create({ user: ada._id, wallet_id: "W-ADA", available: 1000 });
		const a = await pending(ada);
		const b = await pending(ada);
		const done = await tx(ada);
		const r = await call(controller.failedMultipleTransaction, {
			...as(boss),
			method: "PUT",
			body: {
				id: [
					"nope",
					String(new ObjectId()),
					String(a._id),
					String(b._id),
					String(done._id),
				],
			},
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"2 of 5 transactions failed. The others are already settled, no longer there or still with the provider"
		);
		expect(await stored(a)).toMatchObject({ code: 300, charged: false });
		expect(await stored(b)).toMatchObject({ code: 300 });
		expect(await stored(done)).toMatchObject({ code: 200, status: true });
		expect((await walletOf(ada)).available).toBe(1600);
	});

	it("needs a non-empty list and refuses the test channel", async () => {
		const boss = await agent();
		for (const id of [undefined, []]) {
			const r = await call(controller.failedMultipleTransaction, {
				...as(boss),
				body: { id },
			});
			expect(r.status).toBe(404);
		}
		const r = await call(controller.failedMultipleTransaction, {
			...as(boss),
			userDomain: "test",
			body: { id: ["x"] },
		});
		expect(r.status).toBe(400);
	});
});

describe("an agent confirms a pending transaction (successTransaction)", () => {
	const ok = (who: any, id: unknown, extra: object = {}) =>
		call(controller.successTransaction, {
			...as(who),
			method: "PUT",
			params: { id: String(id) },
			...extra,
		});
	let ada: any;
	beforeEach(async () => {
		ada = await person();
		await Wallet.create({ user: ada._id, wallet_id: "W-ADA", available: 1000 });
	});

	it("refuses the test channel, a bad id and a missing one", async () => {
		const boss = await agent();
		let r = await ok(boss, "x", { userDomain: "test" });
		expect(r.status).toBe(400);
		r = await ok(boss, "nope");
		expect(r.status).toBe(400);
		r = await ok(boss, new ObjectId());
		expect(r.status).toBe(404);
	});

	it("confirms one the person had paid for: only the record changes", async () => {
		const boss = await agent();
		const t = await pending(ada);
		const r = await ok(boss, t._id);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"Transaction, airtime pending validated successfully"
		);
		expect(await stored(t)).toMatchObject({ status: true, charged: true });
		expect((await walletOf(ada)).available).toBe(1000);
	});

	it("confirming one that had been refunded charges the person again", async () => {
		const boss = await agent();
		const t = await pending(ada, { charged: false });
		const r = await ok(boss, t._id);
		expect(r.status).toBe(200);
		expect((await walletOf(ada)).available).toBe(700);
	});

	it("says why one that is not pending cannot be confirmed", async () => {
		const boss = await agent();
		const done = await tx(ada);
		let r = await ok(boss, done._id);
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe(
			"Transaction was a successful transaction"
		);
		const failed = await tx(ada, {
			status: false,
			code: 300,
			properties: { resData: { code: 300 } },
		});
		r = await ok(boss, failed._id);
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe(
			"Transaction was not a pending transaction"
		);
	});

	it("ISS-0047: a customer cannot confirm someone else's transaction; their own passes the ownership check", async () => {
		const bo = await person();
		const boT = await pending(bo);
		let r = await ok(ada, boT._id);
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("Transaction not found");
		expect(await stored(boT)).toMatchObject({ code: 400, status: false });
		const mine = await pending(ada);
		r = await ok(ada, mine._id);
		expect(r.status).toBe(200);
	});
});

describe("an agent confirms several (successMultipleTransaction)", () => {
	it("confirms the pending ones only", async () => {
		const boss = await agent();
		const ada = await person();
		await Wallet.create({ user: ada._id, wallet_id: "W-ADA", available: 1000 });
		const a = await pending(ada, { charged: false });
		const b = await pending(ada);
		const failed = await tx(ada, {
			status: false,
			code: 300,
			properties: { resData: { code: 300 } },
		});
		const r = await call(controller.successMultipleTransaction, {
			...as(boss),
			method: "PUT",
			body: {
				id: [
					"nope",
					String(new ObjectId()),
					String(a._id),
					String(b._id),
					String(failed._id),
				],
			},
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"2 of 5 transactions validated. The others are already settled, no longer there or still with the provider"
		);
		expect(await stored(a)).toMatchObject({ status: true });
		expect(await stored(b)).toMatchObject({ status: true });
		expect(await stored(failed)).toMatchObject({ status: false, code: 300 });
		expect((await walletOf(ada)).available).toBe(700);
	});

	it("needs a non-empty list and refuses the test channel", async () => {
		const boss = await agent();
		for (const id of [undefined, []]) {
			const r = await call(controller.successMultipleTransaction, {
				...as(boss),
				body: { id },
			});
			expect(r.status).toBe(404);
		}
		const r = await call(controller.successMultipleTransaction, {
			...as(boss),
			userDomain: "test",
			body: { id: ["x"] },
		});
		expect(r.status).toBe(400);
	});
});

// the 15th of the current month at noon UTC: the same month, week and day in the +01 zone, and not near a year end
const midMonth = () => {
	const now = new Date();
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15, 12));
};
const thisYear = () => String(new Date().getUTCFullYear());
const nonZero = (rows: any[], key: string) =>
	rows.filter(row => row[key] !== 0);

describe("the agent's transaction statistics (getTransactionsStat)", () => {
	it("gives 12 months, 52 weeks and 366 days of counts and totals for each kind of sale", async () => {
		const boss = await agent();
		const ada = await person();
		const when = midMonth();
		await tx(ada, { type: "data", amount: 100, createdAt: when });
		await tx(ada, { type: "data", amount: 50, createdAt: when });
		await tx(ada, { type: "airtime", amount: 20, createdAt: when });
		await tx(ada, { type: "electricity", amount: 30, createdAt: when });
		await tx(ada, { type: "cables", amount: 40, createdAt: when });
		await tx(ada, { type: "biz", amount: 60, createdAt: when });
		// not counted: failed, other domain, an unknown kind
		await tx(ada, {
			type: "data",
			amount: 9000,
			status: false,
			createdAt: when,
		});
		await tx(ada, { type: "data", amount: 9000, code: 300, createdAt: when });
		await tx(ada, {
			type: "data",
			amount: 9000,
			domain: "test",
			createdAt: when,
		});
		await tx(ada, { type: "education", amount: 9000, createdAt: when });
		const r = await call(controller.getTransactionsStat, as(boss));
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Transaction statistics successfully retrieved");
		const { monthly, weekly, daily } = r.body.data;
		expect(monthly).toHaveLength(12);
		expect(weekly).toHaveLength(52);
		expect(daily).toHaveLength(366);
		const month = monthly[when.getUTCMonth()];
		expect(month).toEqual({
			month: when.getUTCMonth() + 1,
			dataCount: 2,
			dataTotal: 150,
			airtimeCount: 1,
			airtimeTotal: 20,
			electricityCount: 1,
			electricityTotal: 30,
			cablesCount: 1,
			cablesTotal: 40,
			bizCount: 1,
			bizTotal: 60,
		});
		expect(nonZero(monthly, "dataCount")).toHaveLength(1);
		const week = nonZero(weekly, "dataCount");
		expect(week).toHaveLength(1);
		// the week of the year as MongoDB counts it: weeks start on Sunday, days before the first Sunday are week 0
		const expectedWeek = Math.floor(
			(moment.utc(when).dayOfYear() - 1 + 7 - moment.utc(when).day()) / 7
		);
		expect(week[0].week).toBe(expectedWeek);
		expect(week[0]).toMatchObject({
			dataCount: 2,
			dataTotal: 150,
			bizTotal: 60,
		});
		const dayOfYear = moment.utc(when).dayOfYear();
		expect(daily[dayOfYear - 1]).toMatchObject({
			day: dayOfYear,
			dataCount: 2,
			dataTotal: 150,
			electricityTotal: 30,
		});
		expect(nonZero(daily, "dataCount")).toHaveLength(1);
	});

	it("`year` picks the year; sales of other years are not in it", async () => {
		const boss = await agent();
		const ada = await person();
		await tx(ada, { amount: 10, createdAt: new Date("2021-05-15T12:00:00Z") });
		await tx(ada, { amount: 99, createdAt: midMonth() });
		let r = await call(controller.getTransactionsStat, {
			...as(boss),
			query: { year: "2021" },
		});
		expect(r.body.data.monthly[4]).toMatchObject({
			dataCount: 1,
			dataTotal: 10,
		});
		expect(nonZero(r.body.data.monthly, "dataCount")).toHaveLength(1);
		r = await call(controller.getTransactionsStat, {
			...as(boss),
			query: { year: "1999" },
		});
		expect(nonZero(r.body.data.monthly, "dataCount")).toHaveLength(0);
		r = await call(controller.getTransactionsStat, as(boss));
		expect(
			r.body.data.monthly.reduce((s: number, m: any) => s + m.dataTotal, 0)
		).toBe(99);
	});

	it("counts a sale just after midnight in the +01 zone on its local day", async () => {
		const boss = await agent();
		const ada = await person();
		// 23:30 UTC on 31 March is 00:30 on 1 April in the +01 zone
		await tx(ada, {
			amount: 5,
			createdAt: new Date(`${thisYear()}-03-31T23:30:00Z`),
		});
		const r = await call(controller.getTransactionsStat, as(boss));
		expect(r.body.data.monthly[2].dataCount).toBe(0);
		expect(r.body.data.monthly[3]).toMatchObject({
			dataCount: 1,
			dataTotal: 5,
		});
	});
});

describe("the filtered statistics (findTransactionsStat)", () => {
	const find = (who: any, body: object, query: object = {}) =>
		call(controller.findTransactionsStat, {
			...as(who),
			method: "POST",
			body,
			query,
		});

	it("totals the amount of the sales that match the type, category and network", async () => {
		const boss = await agent();
		const ada = await person();
		const when = midMonth();
		await tx(ada, {
			type: "data",
			amount: 100,
			transactionType: "Data Share",
			properties: { network: "MTN", resData: { code: 200 } },
			createdAt: when,
		});
		await tx(ada, {
			type: "data",
			amount: 40,
			transactionType: "Data Gifting",
			properties: { network: "GLO", resData: { code: 200 } },
			createdAt: when,
		});
		await tx(ada, { type: "airtime", amount: 7, createdAt: when });
		await tx(ada, {
			type: "data",
			amount: 9000,
			domain: "test",
			createdAt: when,
		});
		const m = when.getUTCMonth();
		let r = await find(boss, {});
		expect(r.status).toBe(200);
		expect(r.body.data.monthly[m]).toEqual({
			month: m + 1,
			dataCount: 3,
			dataTotal: 147,
		});
		expect(r.body.data.weekly).toHaveLength(52);
		expect(r.body.data.daily).toHaveLength(366);
		r = await find(boss, { type: "DATA" });
		expect(r.body.data.monthly[m]).toMatchObject({
			dataCount: 2,
			dataTotal: 140,
		});
		r = await find(boss, { type: "data", category: "gift" });
		expect(r.body.data.monthly[m]).toMatchObject({
			dataCount: 1,
			dataTotal: 40,
		});
		r = await find(boss, { network: "mtn" });
		expect(r.body.data.monthly[m]).toMatchObject({
			dataCount: 1,
			dataTotal: 100,
		});
		const weeks = nonZero(r.body.data.weekly, "dataCount");
		expect(weeks).toHaveLength(1);
		const day = nonZero(r.body.data.daily, "dataCount");
		expect(day).toHaveLength(1);
		expect(day[0].day).toBe(moment.utc(when).dayOfYear());
	});

	it("takes the year from the query", async () => {
		const boss = await agent();
		const ada = await person();
		await tx(ada, { amount: 11, createdAt: new Date("2022-02-15T12:00:00Z") });
		const r = await find(boss, {}, { year: "2022" });
		expect(r.body.data.monthly[1]).toMatchObject({
			dataCount: 1,
			dataTotal: 11,
		});
	});
});

describe("the data profit statistics (getDataTransactionsStat)", () => {
	const stat = (who: any, body: object = {}, query: object = {}) =>
		call(controller.getDataTransactionsStat, {
			...as(who),
			method: "PATCH",
			body,
			query,
		});

	it("totals the PROFIT of the delivered data sales (not the amount), and only data", async () => {
		const boss = await agent();
		const ada = await person();
		const when = midMonth();
		await tx(ada, {
			type: "data",
			amount: 1000,
			profit: 25,
			transactionType: "Data Share",
			properties: { network: "MTN", resData: { code: 200 } },
			createdAt: when,
		});
		await tx(ada, {
			type: "data",
			amount: 1000,
			profit: 5,
			transactionType: "Data Gifting",
			properties: { network: "GLO", resData: { code: 200 } },
			createdAt: when,
		});
		await tx(ada, { type: "airtime", profit: 900, createdAt: when });
		await tx(ada, {
			type: "data",
			profit: 900,
			status: false,
			createdAt: when,
		});
		const m = when.getUTCMonth();
		let r = await stat(boss);
		expect(r.status).toBe(200);
		expect(r.body.data.monthly[m]).toEqual({
			month: m + 1,
			dataCount: 2,
			dataTotal: 30,
		});
		expect(nonZero(r.body.data.weekly, "dataCount")[0]).toMatchObject({
			dataCount: 2,
			dataTotal: 30,
		});
		expect(nonZero(r.body.data.daily, "dataCount")[0]).toMatchObject({
			dataTotal: 30,
		});
		r = await stat(boss, { network: "mtn" });
		expect(r.body.data.monthly[m]).toMatchObject({
			dataCount: 1,
			dataTotal: 25,
		});
		r = await stat(boss, { category: "gifting" });
		expect(r.body.data.monthly[m]).toMatchObject({
			dataCount: 1,
			dataTotal: 5,
		});
		r = await stat(boss, {}, { year: "1999" });
		expect(nonZero(r.body.data.monthly, "dataCount")).toHaveLength(0);
	});
});

describe("the provider's status webhook (manageTransactionWebhook)", () => {
	const hook = (body: object, signature?: string) => {
		const raw = JSON.stringify(body);
		return call(controller.manageTransactionWebhook, {
			method: "POST",
			body,
			rawBody: raw,
			headers:
				signature === undefined ? {} : { "x-webhook-signature": signature },
		});
	};
	const sign = (body: object) =>
		hmacSha512("it-provider-key", JSON.stringify(body));

	it("refuses a callback with no signature or a wrong one", async () => {
		const ada = await person();
		const t = await pending(ada);
		const body = { reference: t.reference, code: 200 };
		let r = await hook(body);
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Invalid signature");
		r = await hook(body, "0".repeat(128));
		expect(r.status).toBe(400);
		expect((await stored(t)).code).toBe(400);
	});

	it("refuses a signed callback about a transaction it does not know", async () => {
		const body = { reference: "nobody", code: 200 };
		const r = await hook(body, sign(body));
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Transaction not found");
	});

	it("applies a signed callback: a pending purchase the provider delivered is confirmed", async () => {
		const ada = await person();
		await Wallet.create({ user: ada._id, wallet_id: "W-ADA", available: 1000 });
		const t = await pending(ada);
		const body = {
			reference: t.reference,
			code: 200,
			message: "done",
			token: "123",
		};
		const r = await hook(body, sign(body));
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Viola");
		expect(await stored(t)).toMatchObject({
			status: true,
			code: 200,
			statusText: "done",
			case: "webhook",
			properties: { token: "123" },
		});
	});
});

describe("telling a reseller about a transaction (manageWebhookCalls)", () => {
	let reseller: any, sale: any;
	beforeEach(async () => {
		reseller = await person();
		sale = await tx(reseller, {
			channel: "api",
			item_id: "REF-9",
			statusText: "successful",
			properties: {
				token: "T-1",
				unit: "5kWh",
				data_pin: "PIN",
				resData: { code: 200 },
			},
		});
		// somebody else's key and address, made first, must never be used for this reseller
		const other = await person();
		await Apikey.create({
			user: other._id,
			live_key: "other-live",
			test_key: "other-test",
			webhook: "https://hooks.example.test/other",
		});
		await Apikey.create({
			user: reseller._id,
			live_key: "live-secret",
			test_key: "test-secret",
			webhook: "https://hooks.example.test/in",
		});
	});

	it("posts the signed details to the reseller's address and records the attempt", async () => {
		axiosPost.mockResolvedValue({ status: 200, data: { ok: true } });
		await controller.manageWebhookCalls(reseller._id, sale._id);
		expect(axiosPost).toHaveBeenCalledTimes(1);
		const [url, payload, options] = axiosPost.mock.calls[0];
		expect(url).toBe("https://hooks.example.test/in");
		expect(JSON.parse(payload)).toEqual({
			code: 200,
			type: "data",
			reference: "REF-9",
			description: sale.description,
			message: "successful",
			data_pin: "PIN",
			token: "T-1",
			unit: "5kWh",
		});
		expect(options.headers["x-webhook-signature"]).toBe(
			hmacSha512("live-secret", payload)
		);
		const rows = await Webhook.find({}).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			attempt: 1,
			code: 200,
			response: { ok: true },
		});
		expect(String(rows[0].user)).toBe(String(reseller._id));
		expect(String(rows[0].transaction)).toBe(String(sale._id));
	});

	it("records a failed attempt with the status the reseller's server answered, and the next call counts again", async () => {
		axiosPost.mockRejectedValueOnce({
			response: { status: 503, data: "down" },
		});
		await controller.manageWebhookCalls(reseller._id, sale._id);
		let row = await Webhook.findOne({}).lean();
		expect(row).toMatchObject({ attempt: 1, code: 503, response: "down" });
		axiosPost.mockRejectedValueOnce(new Error("timeout"));
		await controller.manageWebhookCalls(reseller._id, sale._id);
		row = await Webhook.findOne({}).lean();
		expect(await Webhook.countDocuments()).toBe(1);
		expect(row).toMatchObject({ attempt: 2, code: 400 });
	});

	it("does nothing without an address, for a transaction that did not come through the API, or for an unknown person", async () => {
		await Apikey.updateOne({ user: reseller._id }, { webhook: "" });
		await controller.manageWebhookCalls(reseller._id, sale._id);
		await Apikey.updateOne(
			{ user: reseller._id },
			{ webhook: "https://hooks.example.test/in" }
		);
		const web = await tx(reseller, { channel: "auth" });
		await controller.manageWebhookCalls(reseller._id, web._id);
		await controller.manageWebhookCalls(new ObjectId(), sale._id);
		expect(axiosPost).not.toHaveBeenCalled();
		expect(await Webhook.countDocuments()).toBe(0);
	});
});
