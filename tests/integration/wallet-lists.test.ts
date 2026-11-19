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

// ADR 0015, stage 1: the wallet's lists (history, funds waiting for approval, manual entries, bonuses, funding by
// provider) and the saved cards are read through repositories. Real MongoDB, real controller: what comes back for
// a known data set is what is checked (who sees whose, which domain, search, paging, newest first).
const DB = `arena_it_wallet_lists_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");

let controller: typeof import("@/server/modules/wallet/wallet.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any,
	WalletHistory: any,
	PendingHistory: any,
	Bonus: any,
	Card: any,
	Wallet: any;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/wallet/wallet.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	User = (await import("@/server/models/user.model")).default;
	WalletHistory = (await import("@/server/models/wallet-history.model"))
		.default;
	PendingHistory = (await import("@/server/models/pending-history.model"))
		.default;
	Bonus = (await import("@/server/models/bonus.model")).default;
	Card = (await import("@/server/models/card.model")).default;
	Wallet = (await import("@/server/models/wallet.model")).default;
	for (const m of [User, WalletHistory, PendingHistory, Bonus, Card, Wallet])
		await m.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const m of [User, WalletHistory, PendingHistory, Bonus, Card, Wallet])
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
		firstName: "List",
		lastName: `Person${n}`,
		email: `list${n}@example.test`,
		telephone: `0808300${String(n).padStart(4, "0")}`,
		bvn: `9999${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		privilege: "user",
		referralCode: `LS${n}`,
		...overrides,
	});
};
const as = (u: any, extra: object = {}) => ({ user: u.toObject(), ...extra });
const agent = () => person({ privilege: "agent", isAdmin: true });
const wait = () => new Promise(r => setTimeout(r, 15));

const entry = (u: any, extra: object = {}) =>
	WalletHistory.create({
		user: u._id,
		domain: "live",
		type: "credit",
		title: "wallet",
		amount: 10,
		...extra,
	});

describe("wallet history (getWalletHistory)", () => {
	const list = (u: any, query: object, extra = {}) =>
		call(controller.getWalletHistory, as(u, { query, ...extra }));

	it("refuses a type that does not exist", async () => {
		const boss = await agent();
		const r = await list(boss, { type: "nonsense" });
		expect(r.status).toBe(404);
	});

	it("all: a customer sees their own entries of this domain, newest first; an agent sees everyone's", async () => {
		const boss = await agent();
		const ada = await person();
		const bo = await person();
		await entry(ada, { description: "first" });
		await wait();
		await entry(ada, { description: "second" });
		await entry(bo, { description: "bo's" });
		await entry(ada, { description: "test domain", domain: "test" });
		const mine = await list(ada, { type: "all" });
		expect(mine.body.data.map((e: any) => e.description)).toEqual([
			"second",
			"first",
		]);
		expect(mine.body.data[0].user).toMatchObject({ firstName: "List" });
		expect(mine.body.data[0].user.password).toBeUndefined();
		expect(mine.body.paginate).toMatchObject({ total: 2 });
		const all = await list(boss, { type: "all" });
		expect(all.body.data).toHaveLength(3);
	});

	it("a typed list (bonus, commission...) is the person's own entries with that title", async () => {
		const ada = await person();
		const bo = await person();
		await entry(ada, { title: "bonus", description: "mine" });
		await entry(ada, { title: "commission" });
		await entry(bo, { title: "bonus" });
		const r = await list(ada, { type: "bonus" });
		expect(r.body.data.map((e: any) => e.description)).toEqual(["mine"]);
	});

	it("asking about another person (user=...) lists that person's entries of any title", async () => {
		const boss = await agent();
		const ada = await person();
		await entry(ada, { title: "bonus" });
		await entry(ada, { title: "commission" });
		await entry(boss, { title: "bonus" });
		const r = await list(boss, { type: "wallet", user: String(ada._id) });
		expect(r.body.data).toHaveLength(2);
		expect((await list(boss, { type: "wallet", user: "nope" })).status).toBe(
			404
		);
		const unknown = await list(boss, {
			type: "wallet",
			user: String(new mongoose.Types.ObjectId()),
		});
		expect(unknown.status).toBe(404);
	});

	it("searches the item id and description in any letter case, and amounts and balances when given a number", async () => {
		const ada = await person();
		await entry(ada, {
			item_id: "DATA-0001",
			description: "MTN data",
			amount: 500,
		});
		await entry(ada, {
			item_id: "AIR-0002",
			description: "airtime",
			amount: 20,
			balance: 77,
		});
		const byText = await list(ada, { type: "all", search: "mtn" });
		expect(byText.body.data.map((e: any) => e.item_id)).toEqual(["DATA-0001"]);
		// only the item id (not the description) holds this text, and the search is by any letter case
		const byItem = await list(ada, { type: "all", search: "data-0001" });
		expect(byItem.body.data.map((e: any) => e.item_id)).toEqual(["DATA-0001"]);
		const byDescription = await list(ada, { type: "all", search: "AIRTIME" });
		expect(byDescription.body.data.map((e: any) => e.item_id)).toEqual([
			"AIR-0002",
		]);
		const byAmount = await list(ada, { type: "all", search: "500" });
		expect(byAmount.body.data.map((e: any) => e.item_id)).toEqual([
			"DATA-0001",
		]);
		const byBalance = await list(ada, { type: "all", search: "77" });
		expect(byBalance.body.data.map((e: any) => e.item_id)).toEqual([
			"AIR-0002",
		]);
	});

	it("pages the list and says how many there are in all", async () => {
		const ada = await person();
		for (let i = 0; i < 5; i++) await entry(ada);
		const r = await list(ada, { type: "all", limit: "2", page: "3" });
		expect(r.body.data).toHaveLength(1);
		expect(r.body.paginate).toMatchObject({
			total: 5,
			page: 3,
			limit: 2,
			next: false,
		});
	});
});

describe("manual wallet entries (getWalletManualHistory)", () => {
	it("lists only manual entries of this domain, with the person and their wallet id", async () => {
		const boss = await agent();
		const ada = await person();
		const wallet = await Wallet.create({
			user: ada._id,
			wallet_id: "5550001111",
		});
		await User.findByIdAndUpdate(ada._id, { wallet: wallet._id });
		await entry(ada, { case: "manual", description: "manual 1" });
		await entry(ada, { case: "auto", description: "auto" });
		await entry(ada, {
			case: "manual",
			domain: "test",
			description: "test manual",
		});
		const r = await call(controller.getWalletManualHistory, as(boss));
		expect(r.status).toBe(200);
		expect(r.body.data.map((e: any) => e.description)).toEqual(["manual 1"]);
		expect(r.body.data[0].user).toMatchObject({ firstName: "List" });
		expect(r.body.data[0].user.wallet).toMatchObject({
			wallet_id: "5550001111",
		});
		expect(r.body.paginate.total).toBe(1);
	});
});

describe("bonuses (getWalletBonusHistory)", () => {
	it("lists the domain's bonuses newest first, with who gave and who received", async () => {
		const boss = await agent();
		const ada = await person();
		const bonus = (extra: object) =>
			Bonus.create({
				user: boss._id,
				recipients: [ada._id],
				title: "Promo",
				amount: 50,
				...extra,
			});
		await bonus({ description: "old" });
		await wait();
		await bonus({ description: "new" });
		await bonus({ description: "test", domain: "test" });
		const r = await call(controller.getWalletBonusHistory, as(boss));
		expect(r.body.data.map((b: any) => b.description)).toEqual(["new", "old"]);
		expect(r.body.data[0].user).toMatchObject({ privilege: "agent" });
		expect(r.body.data[0].recipients[0]).toMatchObject({ firstName: "List" });
		expect(r.body.data[0].recipients[0].password).toBeUndefined();
		expect(r.body.paginate.total).toBe(2);
	});
});

describe("funds waiting for the agent (getManualApproval)", () => {
	const waiting = (u: any, extra: object = {}) =>
		PendingHistory.create({
			data: {},
			user: u._id,
			amount: 100,
			domain: "live",
			type: "transfer",
			action: "pending",
			...extra,
		});
	const list = (u: any, query: object) =>
		call(controller.getManualApproval, as(u, { query }));

	it("lists the not-yet-approved fundings of one type and domain, with the person", async () => {
		const boss = await agent();
		const ada = await person();
		await waiting(ada, { amount: 1 });
		await waiting(ada, { amount: 2, action: "declined" });
		await waiting(ada, { amount: 3, action: "approved" }); // decided: not waiting any more
		await waiting(ada, { amount: 4, type: "card" });
		await waiting(ada, { amount: 5, domain: "test" });
		const r = await list(boss, { type: "transfer" });
		expect(r.status).toBe(200);
		expect(r.body.data.map((p: any) => p.amount).sort()).toEqual([1, 2]);
		expect(r.body.data[0].user).toMatchObject({ firstName: "List" });
		expect(r.body.paginate.total).toBe(2);
	});

	it("refuses a type that is not one of virtual, card, transfer", async () => {
		const boss = await agent();
		const r = await list(boss, { type: "cash" });
		expect(r.status).toBe(404);
		expect(r.body.error[0].param).toBe("type");
	});

	it("searches by the person's name, e-mail or telephone, or by amount", async () => {
		const boss = await agent();
		const ada = await person({ firstName: "Chidinma" });
		const bo = await person({ firstName: "Bola" });
		await waiting(ada, { amount: 100 });
		await waiting(bo, { amount: 250 });
		const byName = await list(boss, { type: "transfer", search: "chidi" });
		expect(byName.body.data.map((p: any) => p.amount)).toEqual([100]);
		const byMail = await list(boss, { type: "transfer", search: bo.email });
		expect(byMail.body.data.map((p: any) => p.amount)).toEqual([250]);
		const byAmount = await list(boss, { type: "transfer", search: "250" });
		expect(byAmount.body.data.map((p: any) => p.amount)).toEqual([250]);
		// ISS-0045 (fixed): a word nobody matches lists nobody, with a total of zero
		const nobody = await list(boss, {
			type: "transfer",
			search: "zzzz-nobody",
		});
		expect(nobody.status).toBe(200);
		expect(nobody.body.data).toHaveLength(0);
		expect(nobody.body.paginate.total).toBe(0);
	});
});

describe("fundings by provider (getWalletFundingHistory)", () => {
	const funded = (u: any, provider: string, extra: object = {}) =>
		PendingHistory.create({
			data: { secret: "payload" },
			user: u._id,
			amount: 100,
			provider,
			...extra,
		});
	const list = (u: any, query: object) =>
		call(controller.getWalletFundingHistory, as(u, { query }));

	it("lists one provider's fundings that reached a wallet, without the provider's payload", async () => {
		const boss = await agent();
		const ada = await person();
		const entryDoc = await entry(ada);
		await funded(ada, "paystack", { wallet: entryDoc._id, amount: 1 });
		await funded(ada, "paystack", { amount: 2 }); // never reached a wallet
		await funded(ada, "monnify", { wallet: entryDoc._id, amount: 3 });
		const r = await list(boss, { provider: "Paystack" });
		expect(r.status).toBe(200);
		expect(r.body.data.map((p: any) => p.amount)).toEqual([1]);
		expect(r.body.data[0].data).toBeUndefined();
		expect(r.body.data[0].user).toMatchObject({ firstName: "List" });
		expect(r.body.data[0].wallet).toMatchObject({ amount: 10 });
	});

	it("refuses a provider that is not a funding provider", async () => {
		const boss = await agent();
		const r = await list(boss, { provider: "nowhere" });
		expect(r.status).toBe(400);
		expect(r.body.error[0].param).toBe("provider");
	});

	it("searches by the person or the amount", async () => {
		const boss = await agent();
		const ada = await person({ firstName: "Chidinma" });
		const bo = await person({ firstName: "Bola" });
		const w = await entry(ada);
		await funded(ada, "paystack", { wallet: w._id, amount: 111 });
		await funded(bo, "paystack", { wallet: w._id, amount: 222 });
		const byName = await list(boss, { provider: "paystack", search: "bola" });
		expect(byName.body.data.map((p: any) => p.amount)).toEqual([222]);
		const byAmount = await list(boss, { provider: "paystack", search: "111" });
		expect(byAmount.body.data.map((p: any) => p.amount)).toEqual([111]);
		// ISS-0045 (fixed): a word nobody matches lists nobody, with a total of zero
		const nobody = await list(boss, {
			provider: "paystack",
			search: "zzzz-nobody",
		});
		expect(nobody.status).toBe(200);
		expect(nobody.body.data).toHaveLength(0);
		expect(nobody.body.paginate.total).toBe(0);
	});
});

describe("saved cards (getCardSaved, deleteCardSaved)", () => {
	const card = (u: any, number: string) =>
		Card.create({
			user: u._id,
			card_number: number,
			card_expiry: "12/30",
			card_cvv: "123",
		});

	it("a person sees only their own cards, and not in the test domain", async () => {
		const ada = await person();
		const bo = await person();
		await card(ada, "4111");
		await card(bo, "5222");
		const r = await call(controller.getCardSaved, as(ada));
		expect(r.body.data.map((c: any) => c.card_number)).toEqual(["4111"]);
		expect(
			(await call(controller.getCardSaved, as(ada, { userDomain: "test" })))
				.status
		).toBe(400);
	});

	it("deletes a person's own card and says which one; another person's card is 'not found' and stays", async () => {
		const ada = await person();
		const bo = await person();
		const mine = await card(ada, "4111");
		const theirs = await card(bo, "5222");
		const del = (u: any, cardId: unknown) =>
			call(
				controller.deleteCardSaved,
				as(u, { query: { cardId: String(cardId) } })
			);
		const wrong = await del(ada, theirs._id);
		expect(wrong.status).toBe(404);
		expect(await Card.countDocuments()).toBe(2);
		const ok = await del(ada, mine._id);
		expect(ok.status).toBe(200);
		expect(ok.body.msg).toBe("4111, deleted");
		expect(await Card.findById(mine._id)).toBeNull();
		expect(await Card.findById(theirs._id)).not.toBeNull();
	});
});
