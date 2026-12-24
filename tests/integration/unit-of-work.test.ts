import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { dataModel } from "../support/data";
import { ObjectId } from "../support/object-id";

// ADR 0014: a change to money and its records is ONE unit of work, kept together or not at all. That is a
// promise the database keeps, so it is tested against a real MongoDB replica set (`pnpm db:up`): a failure is
// injected after each step, and requests are made at the same moment.

type Repos = {
	walletRepository: typeof import("@/server/repositories/wallet.repository").walletRepository;
	walletHistoryRepository: typeof import("@/server/repositories/wallet-history.repository").walletHistoryRepository;
	transactionRepository: typeof import("@/server/repositories/transaction.repository").transactionRepository;
	pendingHistoryRepository: typeof import("@/server/repositories/pending-history.repository").pendingHistoryRepository;
	airtimeConverterRepository: typeof import("@/server/repositories/airtime-converter.repository").airtimeConverterRepository;
};
let repos: Repos;
let inTransaction: typeof import("@/server/lib/transaction").inTransaction;
let purchase: typeof import("@/server/services/purchase.service");
let transactions: typeof import("@/server/modules/transactions/transactions.service");
let wallets: typeof import("@/server/modules/wallet/wallet.service");
let upgrade: typeof import("@/server/modules/upgrade/upgrade.service");
let converter: typeof import("@/server/modules/airtime/airtime-converter.service");
let Request: any, Conversion: any, UseCase: any;
let Wallet: any, Transaction: any, History: any, Pending: any, User: any;

const ada = new ObjectId();
const bola = new ObjectId();
const person = (_id: unknown, name: string, n: number) => ({
	_id,
	firstName: name,
	lastName: "Test",
	email: `${name.toLowerCase()}@example.test`,
	telephone: `0800000000${n}`,
	bvn: `1111111111${n}`,
	password: "x",
});

beforeAll(async () => {
	({ inTransaction } = await import("@/server/lib/transaction"));
	repos = {
		...(await import("@/server/repositories/wallet.repository")),
		...(await import("@/server/repositories/wallet-history.repository")),
		...(await import("@/server/repositories/transaction.repository")),
		...(await import("@/server/repositories/pending-history.repository")),
		...(await import("@/server/repositories/airtime-converter.repository")),
	};
	purchase = await import("@/server/services/purchase.service");
	transactions =
		await import("@/server/modules/transactions/transactions.service");
	wallets = await import("@/server/modules/wallet/wallet.service");
	upgrade = await import("@/server/modules/upgrade/upgrade.service");
	converter =
		await import("@/server/modules/airtime/airtime-converter.service");
	Request = await dataModel("become-agent");
	Conversion = await dataModel("airtime-converter");
	UseCase = await dataModel("use-case");
	Wallet = await dataModel("wallet");
	Transaction = await dataModel("transaction");
	History = await dataModel("wallet-history");
	Pending = await dataModel("pending-history");
	User = await dataModel("user");
	for (const model of [
		Wallet,
		Transaction,
		History,
		Pending,
		User,
		Request,
		Conversion,
		UseCase,
	])
		await model.init();
});
afterAll(async () => {});
beforeEach(async () => {
	for (const model of [
		Wallet,
		Transaction,
		History,
		Pending,
		User,
		Request,
		Conversion,
		UseCase,
	])
		await model.deleteMany({});
	await User.create([person(ada, "Ada", 1), person(bola, "Bola", 2)]);
	await Wallet.create([
		{ user: ada, wallet_id: "W-ADA", available: 1000, test_available: 1000 },
		{ user: bola, wallet_id: "W-BOLA", available: 200, test_available: 200 },
	]);
});
afterEach(() => vi.restoreAllMocks());

const walletOf = async (user: unknown) =>
	(await Wallet.findOne({ user })).toObject();
const counts = async () => ({
	transactions: await Transaction.countDocuments(),
	histories: await History.countDocuments(),
	pendings: await Pending.countDocuments(),
});
/** Makes the Nth call of a repository method fail, as a database error half-way through would. */
const failOnCall = (repo: any, method: string, nth: number) => {
	const real = repo[method];
	let calls = 0;
	vi.spyOn(repo, method).mockImplementation((...args: any[]) => {
		calls += 1;
		if (calls === nth) return Promise.reject(new Error(`injected: ${method}`));
		return real(...args);
	});
};

const ctx = (user: unknown, domain: "live" | "test" = "test") => ({
	user: { _id: user, firstName: "Ada", lastName: "Test" },
	domain,
	channel: "web",
});
/** A purchase on the test balances (no provider is asked), with a 2% commission. */
const buy = (amount = 300) =>
	purchase.chargeAndRecord({
		ctx: ctx(ada),
		amount,
		type: "airtime",
		serialCode: "TN|A",
		provider: { path: "unused", body: {} },
		succeeded: () => ({ properties: { resData: { code: 200 } } }),
		refused: () => ({}),
		history: { usage: "airtime", description: "airtime purchase" },
		commission: {
			percent: 2,
			usage: "airtime",
			description: "airtime commission",
		},
	});

describe("inTransaction (real MongoDB replica set)", () => {
	it("keeps everything when the work finishes", async () => {
		await inTransaction(async () => {
			await repos.walletRepository.credit(ada, "live", 50);
			await repos.walletHistoryRepository.create({
				user: ada,
				amount: 50,
				item_id: "WH|W|01|x",
			});
		});
		expect((await walletOf(ada)).available).toBe(1050);
		expect((await counts()).histories).toBe(1);
	});

	it("keeps nothing when the work throws, and rethrows the error", async () => {
		await expect(
			inTransaction(async () => {
				await repos.walletRepository.credit(ada, "live", 50);
				await repos.walletHistoryRepository.create({
					user: ada,
					amount: 50,
					item_id: "WH|W|01|x",
				});
				throw new Error("half-way");
			})
		).rejects.toThrow("half-way");
		expect((await walletOf(ada)).available).toBe(1000);
		expect((await counts()).histories).toBe(0);
	});

	it("work inside the unit sees what the unit wrote before it is committed", async () => {
		await inTransaction(async () => {
			await repos.walletRepository.credit(ada, "live", 50);
			expect((await repos.walletRepository.findByUser(ada)).available).toBe(
				1050
			);
			// ... and nobody outside does
			expect((await walletOf(ada)).available).toBe(1000);
		});
	});
});

describe("a purchase is recorded as one unit of work", () => {
	it("records the transaction, both histories and the commission", async () => {
		await buy(300);
		expect(await walletOf(ada)).toMatchObject({
			test_available: 700,
			test_commission: 6,
		});
		expect(await counts()).toMatchObject({ transactions: 1, histories: 2 });
	});

	it.each([
		["the transaction", "transactionRepository", 1],
		["the wallet history", "walletHistoryRepository", 1],
		["the commission history", "walletHistoryRepository", 2],
	] as const)(
		"a failure writing %s leaves no record and the balance as it was",
		async (_what, repo, nth) => {
			failOnCall(repos[repo], "create", nth);
			await expect(buy(300)).rejects.toThrow(/injected/);
			expect(await walletOf(ada)).toMatchObject({
				test_available: 1000,
				test_commission: 0,
			});
			expect(await counts()).toMatchObject({ transactions: 0, histories: 0 });
		}
	);

	it("ten purchases of 300 at the same moment against 1,000: three succeed, each fully recorded", async () => {
		const results = await Promise.allSettled(
			Array.from({ length: 10 }, () => buy(300))
		);
		expect(results.filter(r => r.status === "fulfilled")).toHaveLength(3);
		expect(await walletOf(ada)).toMatchObject({
			test_available: 100,
			test_commission: 18,
		});
		expect(await counts()).toMatchObject({ transactions: 3, histories: 6 });
	});
});

describe("the agent's actions on a pending transaction", () => {
	const pending = (charged: boolean) =>
		Transaction.create({
			user: ada,
			type: "airtime",
			item_id: `TN|A|01|${Math.random()}`,
			amount: 300,
			reference: `ref-${Math.random()}`,
			status: false,
			charged,
			code: 400,
			description: "airtime",
			properties: { resData: { code: 400 } },
		});

	it("failing one twice at the same moment refunds once", async () => {
		const trans = await pending(true);
		const done = await Promise.all([
			transactions.failPending(trans),
			transactions.failPending(trans),
		]);
		expect(done.filter(Boolean)).toHaveLength(1);
		expect((await walletOf(ada)).available).toBe(1300);
		expect((await Transaction.findById(trans._id)).charged).toBe(false);
	});

	it("a failure during the refund leaves the transaction pending and charged", async () => {
		const trans = await pending(true);
		await History.create({
			user: ada,
			transaction: trans._id,
			amount: 300,
			item_id: "WH|W|01|x",
		});
		failOnCall(repos.walletHistoryRepository, "update", 1);
		await expect(transactions.failPending(trans)).rejects.toThrow(/injected/);
		expect((await walletOf(ada)).available).toBe(1000);
		expect(await Transaction.findById(trans._id)).toMatchObject({
			status: false,
			charged: true,
			code: 400,
		});
	});

	it("confirming one that was refunded, twice at the same moment, charges once", async () => {
		const trans = await pending(false);
		const done = await Promise.all([
			transactions.confirmPending(trans),
			transactions.confirmPending(trans),
		]);
		expect(done.filter(Boolean)).toHaveLength(1);
		expect((await walletOf(ada)).available).toBe(700);
	});

	it("deleting with a refund, twice at the same moment, refunds once", async () => {
		const trans = await pending(true);
		const done = await Promise.all([
			transactions.deleteTransaction(ctx(ada, "live"), trans, true),
			transactions.deleteTransaction(ctx(ada, "live"), trans, true),
		]);
		expect(done.filter(Boolean)).toHaveLength(1);
		expect((await walletOf(ada)).available).toBe(1300);
		expect(await counts()).toMatchObject({ transactions: 0, histories: 1 });
	});

	it("a delete whose reversal cannot be written keeps the transaction and refunds nothing", async () => {
		const trans = await pending(true);
		failOnCall(repos.walletHistoryRepository, "create", 1);
		await expect(
			transactions.deleteTransaction(ctx(ada, "live"), trans, true)
		).rejects.toThrow(/injected/);
		expect((await walletOf(ada)).available).toBe(1000);
		expect(await counts()).toMatchObject({ transactions: 1, histories: 0 });
	});
});

describe("a transfer between two people", () => {
	const send = (amount: number) =>
		wallets.transferFunds(
			ctx(ada, "live"),
			{ type: "email", user: "bola@example.test", amount },
			{ autoFund: "enable" }
		);

	it("moves the money and writes both histories and the record", async () => {
		await send(400);
		expect((await walletOf(ada)).available).toBe(600);
		expect((await walletOf(bola)).available).toBe(600);
		expect(await counts()).toMatchObject({ histories: 2, pendings: 1 });
	});

	it.each([
		["the sender's history", "walletHistoryRepository", 1],
		["the recipient's history", "walletHistoryRepository", 2],
		["the transfer record", "pendingHistoryRepository", 1],
	] as const)(
		"a failure writing %s leaves both balances as they were and no record",
		async (_what, repo, nth) => {
			failOnCall(repos[repo], "create", nth);
			await expect(send(400)).rejects.toThrow(/injected/);
			expect((await walletOf(ada)).available).toBe(1000);
			expect((await walletOf(bola)).available).toBe(200);
			expect(await counts()).toMatchObject({ histories: 0, pendings: 0 });
		}
	);

	it("five transfers of 400 at the same moment from 1,000: two go through, nothing is lost or made", async () => {
		const results = await Promise.allSettled(
			Array.from({ length: 5 }, () => send(400))
		);
		expect(results.filter(r => r.status === "fulfilled")).toHaveLength(2);
		const [a, b] = [await walletOf(ada), await walletOf(bola)];
		expect(a.available).toBe(200);
		expect(b.available).toBe(1000);
		expect(await counts()).toMatchObject({ histories: 4, pendings: 2 });
	});
});

describe("an upgrade to reseller", () => {
	const ask = async () => {
		await UseCase.create({ resellerUpgradeFee: 400 });
		return Request.create({
			user: ada,
			privilege: "reseller",
			status: false,
			stateOfResidence: "Lagos",
			businessName: "Ada Stores",
		});
	};

	it("takes the fee, writes the history, answers the request and changes the privilege", async () => {
		const request = await ask();
		await upgrade.approveUpgrade(ctx(bola, "live"), String(request._id));
		expect((await walletOf(ada)).available).toBe(600);
		expect((await User.findById(ada)).privilege).toBe("reseller");
		expect((await Request.findById(request._id)).status).toBe(true);
		expect((await counts()).histories).toBe(1);
	});

	it("a failure changing the privilege keeps the fee, the history and the answer undone", async () => {
		const request = await ask();
		const users = await import("@/server/repositories/user.repository");
		failOnCall(users.userRepository, "setPrivilege", 1);
		await expect(
			upgrade.approveUpgrade(ctx(bola, "live"), String(request._id))
		).rejects.toThrow(/injected/);
		expect((await walletOf(ada)).available).toBe(1000);
		expect((await Request.findById(request._id)).status).toBe(false);
		expect((await counts()).histories).toBe(0);
	});

	it("approving twice at the same moment takes the fee once", async () => {
		const request = await ask();
		const done = await Promise.allSettled([
			upgrade.approveUpgrade(ctx(bola, "live"), String(request._id)),
			upgrade.approveUpgrade(ctx(bola, "live"), String(request._id)),
		]);
		expect(done.filter(r => r.status === "fulfilled")).toHaveLength(1);
		expect((await walletOf(ada)).available).toBe(600);
	});
});

describe("an airtime-to-cash conversion paid into the wallet", () => {
	const ask = () =>
		Conversion.create({
			user: ada,
			reference: `conv-${Math.random()}`,
			item_id: `AC|01|${Math.random()}`,
			network: "MTN",
			amount: 1000,
			returnAmount: 800,
			credit_mode: "wallet",
			status: false,
			statusText: "pending",
		});

	it("credits the wallet, writes the history and marks it delivered", async () => {
		const conversion = await ask();
		await converter.completeConversion(
			ctx(bola, "live"),
			String(conversion._id)
		);
		expect((await walletOf(ada)).available).toBe(1800);
		expect((await Conversion.findById(conversion._id)).status).toBe(true);
		expect((await counts()).histories).toBe(1);
	});

	it("a failure writing the history leaves the wallet unchanged and the conversion open", async () => {
		const conversion = await ask();
		failOnCall(repos.walletHistoryRepository, "create", 1);
		await expect(
			converter.completeConversion(ctx(bola, "live"), String(conversion._id))
		).rejects.toThrow(/injected/);
		expect((await walletOf(ada)).available).toBe(1000);
		expect((await Conversion.findById(conversion._id)).status).toBe(false);
	});

	it("a declined request is not paid (ISS-0030)", async () => {
		const conversion = await ask();
		const id = String(conversion._id);
		await repos.airtimeConverterRepository.decline(id, "no airtime");
		await expect(
			converter.completeConversion(ctx(bola, "live"), id)
		).rejects.toThrow("Conversion already declined");
		expect((await walletOf(ada)).available).toBe(1000);
		expect((await counts()).histories).toBe(0);
		expect((await Conversion.findById(id)).statusText).toBe("declined");
	});

	it("completing and declining at the same moment give one answer, and pay only if completed", async () => {
		for (let round = 0; round < 5; round++) {
			const before = (await walletOf(ada)).available;
			const id = String((await ask())._id);
			const [completing, declining] = await Promise.allSettled([
				converter.completeConversion(ctx(bola, "live"), id),
				repos.airtimeConverterRepository.decline(id, "no airtime"),
			]);
			const declined =
				declining.status === "fulfilled" && declining.value !== null;
			const paid = completing.status === "fulfilled";
			expect(paid).not.toBe(declined);
			expect((await walletOf(ada)).available).toBe(before + (paid ? 800 : 0));
			expect((await Conversion.findById(id)).statusText).toBe(
				paid ? "delivered" : "declined"
			);
		}
	});

	it("completing twice at the same moment pays once", async () => {
		const conversion = await ask();
		const done = await Promise.allSettled([
			converter.completeConversion(ctx(bola, "live"), String(conversion._id)),
			converter.completeConversion(ctx(bola, "live"), String(conversion._id)),
		]);
		expect(done.filter(r => r.status === "fulfilled")).toHaveLength(1);
		expect((await walletOf(ada)).available).toBe(1800);
	});
});

describe("an exam PIN the agent records by hand (ISS-0029)", () => {
	it("is charged at the price stored for the person's own privilege", async () => {
		const Plan = await dataModel("education-plan");
		const Pin = await dataModel("education-pin");
		await Pin.deleteMany({});
		await Plan.deleteMany({});
		const plan = await Plan.create({
			type: "WAEC",
			price: "600",
			resellerPrice: "550",
			topuserPrice: "500",
			domain: "live",
			enabler: "enable",
		});
		await Pin.create({ type: plan._id, pin: "PIN-1", domain: "live" });
		await User.updateOne({ _id: ada }, { privilege: "reseller" });

		const agent = ctx(bola, "live");
		await transactions.recordManualTransaction(
			{ ...agent, user: { ...agent.user, privilege: "agent" } },
			{
				category: "education",
				type: String(plan._id),
				numberOfPin: 1,
				user: String(ada),
			} as any,
			() => true
		);

		expect((await walletOf(ada)).available).toBe(450);
		expect((await Transaction.findOne({ user: ada })).amount).toBe(550);
	});
});

describe("money coming in from a payment provider (ISS-0041)", () => {
	let funding: typeof import("@/server/modules/wallet/funding.service");
	beforeAll(async () => {
		funding = await import("@/server/modules/wallet/funding.service");
	});
	const fund = (reference: string, overrides: object = {}) =>
		funding.recordFunding({
			provider: "monnify",
			reference,
			userId: ada,
			amount: 500,
			credit: true,
			history: { description: "funded", data: { reference } },
			pending: { data: { reference }, statusText: "SUCCESSFUL_TRANSACTION" },
			...overrides,
		});

	it("credits once, writes the history with the balance the database reports, and the record", async () => {
		const done = await fund("R1");
		expect(done.duplicate).toBe(false);
		expect((await walletOf(ada)).available).toBe(1500);
		const history = await History.findOne({ user: ada });
		expect(history).toMatchObject({
			prevBalance: 1000,
			balance: 1500,
			amount: 500,
		});
		expect(await Pending.findOne({ fundingKey: "monnify:R1" })).toBeTruthy();
	});

	it("the same reference delivered again changes nothing", async () => {
		await fund("R2");
		const again = await fund("R2");
		expect(again.duplicate).toBe(true);
		expect((await walletOf(ada)).available).toBe(1500);
		expect(await counts()).toMatchObject({ histories: 1, pendings: 1 });
	});

	it("the same reference delivered eight times at the same moment credits once", async () => {
		const results = await Promise.all(
			Array.from({ length: 8 }, () => fund("R3"))
		);
		expect(results.filter(r => !r.duplicate)).toHaveLength(1);
		expect((await walletOf(ada)).available).toBe(1500);
		expect(await counts()).toMatchObject({ histories: 1, pendings: 1 });
	});

	it("different references each credit", async () => {
		await Promise.all(["A", "B", "C"].map(r => fund(`multi-${r}`)));
		expect((await walletOf(ada)).available).toBe(2500);
	});

	it("a failure writing the funding record keeps neither the credit nor the history", async () => {
		failOnCall(repos.pendingHistoryRepository, "create", 1);
		await expect(fund("R4")).rejects.toThrow(/injected/);
		expect((await walletOf(ada)).available).toBe(1000);
		expect(await counts()).toMatchObject({ histories: 0, pendings: 0 });
	});

	it("a funding held for the agent writes its records and moves no money", async () => {
		await fund("R5", { credit: false });
		expect((await walletOf(ada)).available).toBe(1000);
		expect(await History.findOne({ user: ada })).toMatchObject({
			prevBalance: 1000,
			balance: 1500,
		});
		expect(await counts()).toMatchObject({ histories: 1, pendings: 1 });
	});

	it("a funding for a person with no wallet is refused and writes nothing", async () => {
		await expect(fund("R6", { userId: new ObjectId() })).rejects.toThrow(
			/wallet not found/
		);
		expect(await counts()).toMatchObject({ histories: 0, pendings: 0 });
	});

	describe("a payment recorded as pending, then confirmed by the provider", () => {
		const waiting = () =>
			Pending.create({
				user: ada,
				amount: 400,
				data: { reference: "P1" },
				status: false,
				statusText: "pending",
			});
		const settle = (id: unknown, outcome: string) =>
			funding.settleFunding({
				pendingId: id,
				outcome,
				update: { status: outcome === "success", statusText: outcome },
				userId: ada,
				amount: 400,
				history: { description: "card" },
			});

		it("success credits once, however many deliveries and however close together", async () => {
			const record = await waiting();
			const done = await Promise.all(
				Array.from({ length: 6 }, () => settle(record._id, "success"))
			);
			expect(done.filter(Boolean)).toHaveLength(1);
			expect((await walletOf(ada)).available).toBe(1400);
			expect((await counts()).histories).toBe(1);
		});

		it("a failed payment credits nothing and a later success still can", async () => {
			const record = await waiting();
			expect(await settle(record._id, "failed")).toBe(true);
			expect((await walletOf(ada)).available).toBe(1000);
			expect(await settle(record._id, "success")).toBe(true);
			expect((await walletOf(ada)).available).toBe(1400);
		});

		it("a failure writing the history leaves the record pending and the balance as it was", async () => {
			const record = await waiting();
			failOnCall(repos.walletHistoryRepository, "create", 1);
			await expect(settle(record._id, "success")).rejects.toThrow(/injected/);
			expect((await walletOf(ada)).available).toBe(1000);
			expect((await Pending.findById(record._id)).statusText).toBe("pending");
		});
	});
});

describe("the provider's webhooks, signed, delivered more than once (ISS-0041)", () => {
	const deliver = async (name: string, raw: string, headers: object) => {
		const { ApiResponse } = await import("@/server/http/response");
		const controller =
			await import("@/server/modules/wallet/wallet.controller");
		const res = new ApiResponse();
		await (controller as any)[name](
			{ rawBody: raw, body: JSON.parse(raw), headers } as any,
			res
		);
		return res.toResponse().status;
	};
	const sign = async (key: string, raw: string) =>
		(await import("@/server/lib/webhook")).hmacSha512(key, raw);

	it("Paystack: a card payment delivered five times at the same moment credits once", async () => {
		vi.stubEnv("PAYSTACK_KEY", "sk_it");
		await UseCase.create({ autoFund: "enable" });
		const raw = JSON.stringify({
			event: "charge.success",
			data: {
				currency: "NGN",
				reference: "PS-1",
				amount: 250000, // kobo
				status: "success",
				customer: { email: "ada@example.test" },
			},
		});
		const headers = { "x-paystack-signature": await sign("sk_it", raw) };
		const statuses = await Promise.all(
			Array.from({ length: 5 }, () =>
				deliver("WebhookLinkPaystack", raw, headers)
			)
		);
		expect(statuses).toEqual([200, 200, 200, 200, 200]);
		expect((await walletOf(ada)).available).toBe(3500); // 1000 + NGN 2,500, once
		expect(await counts()).toMatchObject({ histories: 1, pendings: 1 });
		vi.unstubAllEnvs();
	});

	it("Monnify: a payment into the wallet delivered three times at the same moment credits once", async () => {
		vi.stubEnv("MONNIFY_SECRET_KEY", "mk_it");
		await UseCase.create({ autoFund: "enable" });
		const raw = JSON.stringify({
			eventType: "SUCCESSFUL_TRANSACTION",
			eventData: {
				transactionReference: "MNFY|1",
				settlementAmount: 700,
				paymentStatus: "PAID",
				currency: "NGN",
				paymentMethod: "CARD",
				product: { type: "WEB_SDK", reference: "ref" },
				customer: { email: "ada@example.test" },
			},
		});
		const headers = { "monnify-signature": await sign("mk_it", raw) };
		const statuses = await Promise.all(
			Array.from({ length: 3 }, () => deliver("WebhookMonnify", raw, headers))
		);
		expect(statuses).toEqual([200, 200, 200]);
		expect((await walletOf(ada)).available).toBe(1700);
		expect(await counts()).toMatchObject({ histories: 1, pendings: 1 });
	});
});
