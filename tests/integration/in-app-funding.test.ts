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

// ISS-0041: a card payment the customer reports from the app (verify by reference) is credited once per provider
// reference, on its own, when asked again, and together with the provider's webhook for the same payment.
// Real MongoDB replica set; the payment providers are replaced by stand-ins.
const DB = `arena_it_in_app_funding_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("PAYSTACK_KEY", "sk_it");
vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "flw_it");
vi.stubEnv("FLUTTERWAVE_PUBLIC_KEY", "flw_pub_it");

const paystackVerify = vi.hoisted(() => ({
	data: {} as any,
}));
vi.mock("axios", () => ({
	default: {
		get: async () => ({ data: { status: true, data: paystackVerify.data } }),
	},
}));
vi.mock("flutterwave-node-v3", () => ({
	default: class {
		Transaction = {
			verify: async () => ({
				data: {
					status: "successful",
					amount_settled: 700,
					flw_ref: "FLW-1",
					tx_ref: "plain",
					payment_type: "card",
					processor_response: "Approved",
				},
			}),
		};
	},
}));

const ada = new mongoose.Types.ObjectId();
let controller: typeof import("@/server/modules/wallet/wallet.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let hmacSha512: typeof import("@/server/lib/webhook").hmacSha512;
let Wallet: any, History: any, Pending: any, UseCase: any, User: any;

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
	for (const model of [Wallet, History, Pending, UseCase, User])
		await model.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const model of [Wallet, History, Pending, UseCase, User])
		await model.deleteMany({});
	await User.create({
		_id: ada,
		firstName: "Ada",
		lastName: "Test",
		email: "ada@example.test",
		telephone: "08000000001",
		bvn: "11111111111",
		password: "x",
	});
	await Wallet.create({ user: ada, wallet_id: "W-ADA", available: 1000 });
	await UseCase.create({
		fundWallet: "enable",
		fundWalletPaystack: "enable",
		fundWalletFlutterwave: "enable",
		autoFund: "enable",
		cardFundingMini: 0,
		cardFundingMax: 1e9,
	});
	paystackVerify.data = {
		status: "success",
		reference: "PS-APP-1",
		amount: 500000, // kobo
		fees: 10000,
		gateway_response: "Successful",
	};
});

const available = async () => (await Wallet.findOne({ user: ada })).available;
const call = async (name: string, req: object) => {
	const res = new ApiResponse();
	await (controller as any)[name](
		{ user: { _id: ada }, userDomain: "live", userAuth: "web", ...req } as any,
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};
const verify = (reference = "PS-APP-1") =>
	call("fundWallet", { body: { reference } });

describe("Paystack: the customer reports a payment from the app", () => {
	it("credits the amount less fees and answers with the wallet history", async () => {
		const r = await verify();
		expect(r.status).toBe(200);
		expect(await available()).toBe(1000 + 4900);
		expect(r.body.data).toMatchObject({ amount: 4900, type: "credit" });
		expect(await History.countDocuments()).toBe(1);
		expect(await Pending.countDocuments()).toBe(1);
	});

	it("asking again with the same reference does not credit again, and still answers", async () => {
		await verify();
		const again = await verify();
		expect(again.status).toBe(200);
		expect(again.body.data).toMatchObject({ amount: 4900 });
		expect(await available()).toBe(5900);
		expect(await History.countDocuments()).toBe(1);
	});

	it("six requests with the same reference at the same moment credit once", async () => {
		const done = await Promise.all(Array.from({ length: 6 }, () => verify()));
		expect(done.every(r => r.status === 200)).toBe(true);
		expect(await available()).toBe(5900);
		expect(await History.countDocuments()).toBe(1);
	});

	it("the provider's webhook for the same payment, before or at the same time, credits nothing more", async () => {
		const raw = JSON.stringify({
			event: "charge.success",
			data: {
				reference: "PS-APP-1",
				amount: 500000,
				status: "success",
				customer: { email: "ada@example.test" },
			},
		});
		const hook = async () => {
			const res = new ApiResponse();
			await controller.WebhookLinkPaystack(
				{
					rawBody: raw,
					body: JSON.parse(raw),
					headers: { "x-paystack-signature": hmacSha512("sk_it", raw) },
				} as any,
				res
			);
			return res.toResponse().status;
		};
		const [h1, v1, h2, v2] = await Promise.all([
			hook(),
			verify(),
			hook(),
			verify(),
		]);
		expect([h1, h2]).toEqual([200, 200]);
		expect([v1.status, v2.status]).toEqual([200, 200]);
		// one of the two ways credited: the webhook credits the gross NGN 5,000, the app the NGN 4,900 after fees
		expect([6000, 5900]).toContain(await available());
		expect(await History.countDocuments()).toBe(1);
		expect(await Pending.countDocuments()).toBe(1);
	});

	it("a payment that did not succeed credits nothing", async () => {
		paystackVerify.data = { ...paystackVerify.data, status: "failed" };
		const r = await verify();
		expect(r.status).toBe(400);
		expect(await available()).toBe(1000);
		expect(await History.countDocuments()).toBe(0);
	});
});

describe("Flutterwave: the customer reports a payment from the app", () => {
	const report = () =>
		call("fundWalletFlutterwave", {
			body: { flw_ref: "FLW-1", amount: 700, transaction_id: "1" },
		});

	it("credits the settled amount once", async () => {
		const r = await report();
		expect(r.status).toBe(200);
		expect(await available()).toBe(1700);
	});

	it("asking again is refused as a duplicate and credits nothing", async () => {
		await report();
		const again = await report();
		expect(again.status).toBe(400);
		expect(await available()).toBe(1700);
	});

	it("four requests at the same moment: one credits, the others are refused", async () => {
		const done = await Promise.all(Array.from({ length: 4 }, () => report()));
		expect(done.filter(r => r.status === 200)).toHaveLength(1);
		expect(done.filter(r => r.status === 400)).toHaveLength(3);
		expect(await available()).toBe(1700);
		expect(await History.countDocuments()).toBe(1);
	});
});
