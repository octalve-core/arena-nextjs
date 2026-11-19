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

// ADR 0015, stage 1: the rest of wallet.controller (the Cebiz, Paystack, Monnify and Flutterwave webhooks, the
// card-payment follow-up, withdrawals, wallet accounts, payment references) reaches the database only through
// repositories. Real MongoDB, real controller, signed requests; the payment providers are stand-ins. The
// provider-agnostic money rules (credit once, atomic) are in unit-of-work.test.ts; these check each entry point.
const DB = `arena_it_wallet_funding_paths_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("PAYSTACK_KEY", "sk_it");
vi.stubEnv("MONNIFY_SECRET_KEY", "mk_it");
vi.stubEnv("CEBIZ_WEBHOOK_SECRET", "cebiz_it");
vi.stubEnv("FLUTTERWAVE_HASH_KEY", "flw_hash_it");
vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "flw_it");
vi.stubEnv("FLUTTERWAVE_PUBLIC_KEY", "flw_pub_it");
vi.stubEnv("AGENT_ACCOUNT_NAME", "Data Arena");

const world = vi.hoisted(() => ({
	paystackBalance: 1e9,
	transferStatus: "success" as string,
	chargeStep: { status: "send_otp", reference: "CH-1" } as any,
	flwVerified: "successful" as string,
	posts: [] as string[],
}));
vi.mock("axios", () => ({
	default: {
		get: async (url: string) => {
			if (url === "/balance")
				return { data: { data: [{ balance: world.paystackBalance }] } };
			return { data: {} };
		},
		post: async (url: string) => {
			world.posts.push(url.trim());
			if (url.startsWith("/transferrecipient"))
				return {
					data: {
						data: {
							recipient_code: "RCP_1",
							details: { account_name: "ADA TEST", bank_name: "GTB" },
						},
					},
				};
			if (url.startsWith("/transfer"))
				return {
					data: {
						status: true,
						message: "Transfer has been queued",
						data: {
							status: world.transferStatus,
							currency: "NGN",
							amount: 500000,
							transfer_code: "TRF_X",
						},
					},
				};
			if (url.startsWith("/charge/submit_"))
				return { data: { data: world.chargeStep } };
			return { data: {} };
		},
		put: async () => ({ data: {} }),
		delete: async () => ({ data: {} }),
	},
}));
vi.mock("flutterwave-node-v3", () => ({
	default: class {
		Transaction = {
			verify: async () => ({
				data: {
					status: world.flwVerified,
					amount_settled: 700,
					flw_ref: "FLW-WH-1",
					payment_type: "card",
					processor_response: "Approved",
				},
			}),
		};
	},
}));

const ada = new mongoose.Types.ObjectId();
const boss = new mongoose.Types.ObjectId();
let controller: typeof import("@/server/modules/wallet/wallet.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let hmacSha512: typeof import("@/server/lib/webhook").hmacSha512;
let Wallet: any,
	History: any,
	Pending: any,
	UseCase: any,
	User: any,
	Notification: any;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/wallet/wallet.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	({ hmacSha512 } = await import("@/server/lib/webhook"));
	Wallet = (await import("@/server/models/wallet.model")).default;
	History = (await import("@/server/models/wallet-history.model")).default;
	Pending = (await import("@/server/models/pending-history.model")).default;
	UseCase = (await import("@/server/models/use-case.model")).default;
	User = (await import("@/server/models/user.model")).default;
	Notification = (await import("@/server/models/notification.model")).default;
	for (const m of [Wallet, History, Pending, UseCase, User, Notification])
		await m.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const m of [Wallet, History, Pending, UseCase, User, Notification])
		await m.deleteMany({});
	await User.create({
		_id: ada,
		firstName: "Ada",
		lastName: "Test",
		email: "ada@example.test",
		telephone: "08000000001",
		bvn: "11111111111",
		password: "x",
	});
	await User.create({
		_id: boss,
		firstName: "Boss",
		lastName: "Agent",
		email: "boss@example.test",
		telephone: "08000000002",
		bvn: "22222222222",
		password: "x",
		privilege: "agent",
		isAdmin: true,
	});
	await Wallet.create({ user: ada, wallet_id: "W-ADA", available: 1000 });
	await UseCase.create({
		fundWallet: "enable",
		fundWalletPaystack: "enable",
		fundWalletFlutterwave: "enable",
		autoFund: "enable",
		cardFundingMini: 100,
		cardFundingMax: 50000,
	});
	world.paystackBalance = 1e9;
	world.transferStatus = "success";
	world.chargeStep = { status: "send_otp", reference: "CH-1" };
	world.flwVerified = "successful";
	world.posts.length = 0;
});

const available = async () => (await Wallet.findOne({ user: ada })).available;
const sign = (key: string, raw: string) => hmacSha512(key, raw);
const call = async (name: string, req: object) => {
	const res = new ApiResponse();
	await (controller as any)[name](
		{
			user: { _id: ada },
			userDomain: "live",
			userAuth: "web",
			headers: {},
			body: {},
			query: {},
			...req,
		} as any,
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};
const webhook = (
	name: string,
	payload: object,
	header: string,
	key: string
) => {
	const raw = JSON.stringify(payload);
	return call(name, {
		rawBody: raw,
		body: payload,
		user: undefined,
		headers: { [header]: sign(key, raw) },
	});
};
const flwWebhook = (payload: object, hash = "flw_hash_it") =>
	call("WebhookFlutterwave", {
		body: payload,
		user: undefined,
		headers: { "verif-hash": hash },
	});

describe("Cebiz webhook (WebhookLinkCebiz)", () => {
	const event = (reference: string, amount = 300) => ({
		eventType: "transaction.successful",
		data: { reference, amount, cahnnel: "transfer" },
		customer: { wallet_id: "W-ADA" },
	});
	const deliver = (payload: object, key = "cebiz_it") =>
		webhook("WebhookLinkCebiz", payload, "x-cebiz-signature", key);

	it("credits the wallet the customer's wallet id names, records it, and tells the person", async () => {
		const r = await deliver(event("CB-1"));
		expect(r.status).toBe(200);
		expect(await available()).toBe(1300);
		expect(await History.countDocuments()).toBe(1);
		expect(await Pending.findOne({ provider: "cebiz" })).toMatchObject({
			type: "virtual",
			action: "approved",
		});
		const notice = await Notification.findOne({ title: "Cebiz" });
		expect(notice.message).toContain("NGN 300");
		expect(String(notice.recipients[0])).toBe(String(ada));
	});

	it("delivered twice credits once", async () => {
		await deliver(event("CB-2"));
		await deliver(event("CB-2"));
		expect(await available()).toBe(1300);
		expect(await Notification.countDocuments()).toBe(1);
	});

	it("ignores a payment the client's verification already recorded under its nested reference", async () => {
		await Pending.create({
			data: { data: { reference: "CB-3" } },
			amount: 300,
		});
		const r = await deliver(event("CB-3"));
		expect(r.status).toBe(200);
		expect(await available()).toBe(1000);
		expect(await History.countDocuments()).toBe(0);
	});

	it("refuses a wrong signature, and answers 503 while no secret is configured; nothing is credited", async () => {
		expect((await deliver(event("CB-4"), "wrong")).status).toBe(400);
		vi.stubEnv("CEBIZ_WEBHOOK_SECRET", "");
		expect((await deliver(event("CB-5"))).status).toBe(503);
		vi.stubEnv("CEBIZ_WEBHOOK_SECRET", "cebiz_it");
		expect(await available()).toBe(1000);
	});

	it("holds the funding for the agent (no money moved) when automatic funding is off", async () => {
		await UseCase.deleteMany({});
		await UseCase.create({ autoFund: "disable" });
		await deliver(event("CB-6"));
		expect(await available()).toBe(1000);
		expect(await Pending.findOne({ provider: "cebiz" })).toMatchObject({
			action: "pending",
		});
	});
});

describe("Paystack webhook: identification and transfers (WebhookLinkPaystack)", () => {
	const deliver = (payload: object) =>
		webhook("WebhookLinkPaystack", payload, "x-paystack-signature", "sk_it");

	it("a failed customer identification is kept on the wallet and tells the agent and the person (ISS-0046)", async () => {
		const r = await deliver({
			event: "customeridentification.failed",
			data: { email: "ada@example.test", identification: "x" },
			reason: "Could not match the BVN",
		});
		expect(r.status).toBe(200);
		// ISS-0046 (fixed): the result, with the reason, is kept on the wallet
		expect(
			(await Wallet.findOne({ user: ada }).lean()).customeridentification
		).toMatchObject({
			email: "ada@example.test",
			identification: "x",
			reason: "Could not match the BVN",
		});
		const notice = await Notification.findOne({ title: "Paystack" });
		expect(notice.message).toBe(
			"Customer identification failed: Could not match the BVN"
		);
		expect(notice.recipients.map(String).sort()).toEqual(
			[String(boss), String(ada)].sort()
		);
	});

	it("a charge for a payment the app recorded as pending (under its nested reference) settles that record, once", async () => {
		const pending = await Pending.create({
			data: { data: { reference: "PS-NESTED" } },
			user: ada,
			amount: 123,
			statusText: "pending",
		});
		const charge = {
			event: "charge.success",
			data: {
				reference: "PS-NESTED",
				amount: 250000, // a different amount: only the recorded 123 may be credited
				status: "success",
				gateway_response: "Approved",
				customer: { email: "ada@example.test" },
			},
		};
		await deliver(charge);
		await deliver(charge);
		expect(await available()).toBe(1123);
		expect(await Pending.findById(pending._id)).toMatchObject({
			statusText: "success",
			status: true,
		});
		expect(await Pending.countDocuments()).toBe(1);
		expect(await History.countDocuments()).toBe(1);
	});

	it("a successful identification tells no one, and is kept on the wallet (ISS-0046)", async () => {
		await deliver({
			event: "customeridentification.success",
			data: { email: "ada@example.test", identification: "x" },
		});
		expect(
			(await Wallet.findOne({ user: ada }).lean()).customeridentification
		).toMatchObject({ email: "ada@example.test", identification: "x" });
		expect(await Notification.countDocuments()).toBe(0);
	});

	it("a transfer that went through settles the withdrawal record by its transfer code and tells the person", async () => {
		const pending = await Pending.create({
			data: { transfer_code: "TRF_9" },
			user: ada,
			amount: 5000,
			statusText: "pending",
		});
		const r = await deliver({
			event: "transfer.success",
			data: { transfer_code: "TRF_9" },
		});
		expect(r.status).toBe(200);
		expect(await Pending.findById(pending._id)).toMatchObject({
			status: true,
			statusText: "success",
		});
		const notice = await Notification.findOne({ user: ada });
		expect(notice.message).toContain("Withdrawal of NGN 5,000 success");
	});

	it("a failed transfer is recorded as failed, with the reason", async () => {
		const pending = await Pending.create({
			data: { transfer_code: "TRF_8" },
			user: ada,
			amount: 5000,
			statusText: "pending",
		});
		await deliver({
			event: "transfer.failed",
			data: { transfer_code: "TRF_8" },
			reason: "Account closed",
		});
		const after = await Pending.findById(pending._id);
		expect(after).toMatchObject({ status: false, statusText: "failed" });
		expect(after.data).toMatchObject({ reason: "Account closed" });
	});

	it("an event for a transfer already recorded as a success leaves the record alone", async () => {
		const pending = await Pending.create({
			data: { transfer_code: "TRF_7" },
			user: ada,
			amount: 5000,
			statusText: "success",
			status: true,
		});
		await deliver({
			event: "transfer.failed",
			data: { transfer_code: "TRF_7" },
		});
		expect(await Pending.findById(pending._id)).toMatchObject({
			status: true,
			statusText: "success",
		});
	});
});

describe("Monnify webhook, by e-mail and by an earlier record", () => {
	const event = (transactionReference: string, extra: object = {}) => ({
		eventType: "SUCCESSFUL_TRANSACTION",
		eventData: {
			transactionReference,
			settlementAmount: 700,
			paymentMethod: "CARD",
			product: { type: "WEB_SDK", reference: "ref" },
			customer: { email: "ada@example.test" },
			...extra,
		},
	});
	const deliver = (payload: object) =>
		webhook("WebhookMonnify", payload, "monnify-signature", "mk_it");

	it("a card payment names the person by e-mail: their wallet is credited", async () => {
		await deliver(event("MNFY|10"));
		expect(await available()).toBe(1700);
	});

	it("a reserved-account payment names the wallet by its id", async () => {
		await deliver(
			event("MNFY|11", {
				product: { type: "RESERVED_ACCOUNT", reference: "W-ADA" },
				customer: { email: "nobody@example.test" },
			})
		);
		expect(await available()).toBe(1700);
		expect(await Pending.findOne({ provider: "monnify" })).toMatchObject({
			type: "virtual",
		});
	});

	it("a payment from nobody known credits nothing", async () => {
		await deliver(
			event("MNFY|12", { customer: { email: "stranger@example.test" } })
		);
		expect(await available()).toBe(1000);
		expect(await History.countDocuments()).toBe(0);
	});

	it("a payment already recorded under its transaction reference is ignored", async () => {
		await Pending.create({
			data: { transactionReference: "MNFY|13" },
			amount: 700,
		});
		await deliver(event("MNFY|13"));
		expect(await available()).toBe(1000);
	});
});

describe("Flutterwave webhook", () => {
	const event = (flw_ref = "FLW-WH-1") => ({
		event: "charge.completed",
		data: {
			id: 55,
			flw_ref,
			status: "successful",
			amount: 700,
			app_fee: 0,
			payment_type: "card",
			narration: "wallet",
			customer: { email: "ada@example.test" },
		},
	});

	it("credits the person, once per payment reference, however often it is delivered", async () => {
		expect((await flwWebhook(event())).status).toBe(200);
		await flwWebhook(event());
		expect(await available()).toBe(1700);
		expect(await History.countDocuments()).toBe(1);
		expect(await Notification.countDocuments()).toBe(1);
	});

	it("refuses a request that does not carry the hash, and credits nothing", async () => {
		expect((await flwWebhook(event(), "wrong")).status).toBe(400);
		expect(await available()).toBe(1000);
	});

	it("credits nothing when Flutterwave does not confirm the payment, or the person is unknown", async () => {
		world.flwVerified = "failed";
		await flwWebhook(event("FLW-WH-2"));
		world.flwVerified = "successful";
		const stranger = event("FLW-WH-3");
		stranger.data.customer.email = "stranger@example.test";
		await flwWebhook(stranger);
		expect(await available()).toBe(1000);
	});

	it("ignores a payment already recorded under its Flutterwave reference", async () => {
		await Pending.create({ data: { flw_ref: "FLW-WH-4" }, amount: 700 });
		await flwWebhook(event("FLW-WH-4"));
		expect(await available()).toBe(1000);
	});
});

describe("Flutterwave reported from the app, against the wallet history", () => {
	it("a payment already in the wallet history under its reference is refused as a possible duplicate", async () => {
		await History.create({
			user: ada,
			title: "wallet",
			data: { flw_ref: "FLW-WH-1" },
			amount: 700,
		});
		const r = await call("fundWalletFlutterwave", {
			body: { flw_ref: "FLW-WH-1", amount: 700, transaction_id: "1" },
		});
		expect(r.status).toBe(400);
		expect(r.body.error[0].param).toBe("flw_ref");
		expect(await available()).toBe(1000);
	});
});

describe("a card payment that is still waiting for the customer (updateWalletFunding)", () => {
	const answer = (reference: string, user = ada) =>
		call("updateWalletFunding", {
			user: { _id: user },
			body: { reference, otp: "123456", status: "send_otp" },
		});

	it("keeps the customer's open payment record up to date with the provider's latest answer", async () => {
		const open = await Pending.create({
			data: { reference: "CH-1", step: "old" },
			user: ada,
			amount: 100,
			statusText: "send_otp",
		});
		world.chargeStep = { status: "send_pin", reference: "CH-1" };
		const r = await answer("CH-1");
		expect(r.status).toBe(200);
		const after = await Pending.findById(open._id);
		expect(after).toMatchObject({
			statusText: "send_pin",
			type: "card",
			provider: "paystack",
			action: "approved",
		});
		expect(after.data).toMatchObject({ status: "send_pin" });
		expect(await available()).toBe(1000);
	});

	it("never touches somebody else's payment record with the same reference", async () => {
		const theirs = await Pending.create({
			data: { reference: "CH-1", step: "theirs" },
			user: boss,
			amount: 100,
			statusText: "send_otp",
		});
		world.chargeStep = { status: "send_pin", reference: "CH-1" };
		await answer("CH-1");
		expect(await Pending.findById(theirs._id)).toMatchObject({
			statusText: "send_otp",
		});
	});

	it("holds the record for the agent when automatic funding is off", async () => {
		await UseCase.deleteMany({});
		await UseCase.create({
			fundWallet: "enable",
			fundWalletPaystack: "enable",
			autoFund: "disable",
		});
		const open = await Pending.create({
			data: { reference: "CH-2" },
			user: ada,
			amount: 100,
		});
		world.chargeStep = { status: "send_pin", reference: "CH-2" };
		await answer("CH-2");
		expect(await Pending.findById(open._id)).toMatchObject({
			action: "pending",
		});
	});
});

describe("withdrawing to a bank account (withdrawToExternalAccount)", () => {
	const withdraw = (amount = 5000) =>
		call("withdrawToExternalAccount", {
			body: {
				amount,
				narration: "cash out",
				bank_code: "058",
				account_name: "ADA TEST",
				account_number: "0123456789",
			},
		});

	it("records the withdrawal, settled, with the account it went to, and tells the person (ISS-0046)", async () => {
		const r = await withdraw();
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Transfer has been queued");
		const record = await Pending.findOne({ user: ada });
		expect(record).toMatchObject({
			amount: 5000,
			status: true,
			statusText: "success",
		});
		// ISS-0046 (fixed): who the money went to is kept on the record
		expect(record.banks).toMatchObject({
			reciever_name: "ADA TEST",
			bank_name: "GTB",
			account_number: "0123456789",
			bank_code: "058",
		});
		const notice = await Notification.findOne({ user: ada });
		expect(notice.message).toContain("Withdrawal success of NGN");
		expect(notice.message).toContain("5,000");
	});

	it("a withdrawal the provider has only queued is recorded as it stands, with no notice yet", async () => {
		world.transferStatus = "pending";
		await withdraw();
		expect(await Pending.findOne({ user: ada })).toMatchObject({
			status: false,
			statusText: "pending",
		});
		expect(await Notification.countDocuments()).toBe(0);
	});

	it("is refused, and nothing is recorded, when the Paystack balance cannot cover the amount and fees", async () => {
		world.paystackBalance = 100;
		const r = await withdraw();
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toContain("Insufficient");
		expect(await Pending.countDocuments()).toBe(0);
		expect(world.posts).toEqual([]);
	});

	it("is refused for an amount that is not positive, and in the test domain", async () => {
		expect((await withdraw(0)).status).toBe(400);
		expect(
			(
				await call("withdrawToExternalAccount", {
					userDomain: "test",
					body: {},
				})
			).status
		).toBe(400);
		expect(await Pending.countDocuments()).toBe(0);
	});
});

describe("making a wallet for a person (generateWalletAccount)", () => {
	const make = (email: string, telephone = "08031234567") =>
		call("generateWalletAccount", { body: { email, telephone } });

	it("opens a wallet named after the telephone number's last ten digits", async () => {
		await User.create({
			firstName: "New",
			lastName: "Person",
			email: "new@example.test",
			telephone: "08031234567",
			bvn: "33333333333",
			password: "x",
		});
		const r = await make("new@example.test");
		expect(r.status).toBe(201);
		expect(r.body.data.wallet_id).toBe("8031234567");
		expect(await Wallet.countDocuments()).toBe(2);
	});

	it("refuses an unknown e-mail and a person who already has a wallet", async () => {
		expect((await make("nobody@example.test")).status).toBe(404);
		const again = await make("ada@example.test");
		expect(again.status).toBe(404);
		expect(again.body.error[0].msg).toBe("User wallet exist");
		expect(await Wallet.countDocuments()).toBe(1);
	});
});

describe("a payment reference for the app (generateTransactionReference)", () => {
	const reference = (amount: number) =>
		call("generateTransactionReference", { query: { amount: String(amount) } });

	it("makes the next serial number in the agent's wallet category, counting the person's last day", async () => {
		const first = await reference(500);
		expect(first.status).toBe(200);
		expect(first.body.data).toMatch(/^DATA\|ARENA\|WH\|W\|01\|[0-9A-Z]+$/);
		await History.create({
			user: ada,
			title: "wallet",
			item_id: first.body.data,
		});
		const second = await reference(500);
		expect(second.body.data).toMatch(/^DATA\|ARENA\|WH\|W\|02\|[0-9A-Z]+$/);
	});

	it("refuses an amount below the minimum or above the maximum", async () => {
		const low = await reference(50);
		expect(low.status).toBe(400);
		expect(low.body.error[0].param).toBe("cardFundingMini");
		const high = await reference(60000);
		expect(high.status).toBe(400);
		expect(high.body.error[0].param).toBe("cardFundingMax");
	});
});
