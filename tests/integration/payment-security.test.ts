import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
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
import { dataModel } from "../support/data";

// What money a request can move: a card payment funds a wallet only when it is the signed-in person's own naira
// payment, and a purchase is charged what the catalogue says, in whole units. The whole API runs; the payment and
// product providers are local stand-ins.
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("PAYSTACK_KEY", "sk_it");
vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "FLWSECK-live-it");
vi.stubEnv("FLUTTERWAVE_PUBLIC_KEY", "flw_pub_it");
vi.stubEnv("FLUTTERWAVE_HASH_KEY", "flw_hash_it");
vi.stubEnv("MONNIFY_SECRET_KEY", "mk_it");
vi.stubEnv("AGENT_ACCOUNT_NAME", "Data Arena");
vi.stubEnv("PROVIDER_API_NAME", "it-provider");
vi.stubEnv("PROVIDER_API_KEY", "it-key");
vi.stubEnv("MAIL_TRANSPORT", "inbox");
vi.stubEnv("LOG_LEVEL", "silent");

const world = vi.hoisted(() => ({
	/** what Paystack's verification answers, by reference */
	paystack: {} as Record<string, any>,
	/** what Flutterwave's verification answers, by transaction id */
	flutterwave: {} as Record<string, any>,
}));

vi.mock("flutterwave-node-v3", () => ({
	default: class {
		Transaction = {
			verify: async ({ id }: { id: string }) => ({
				data: world.flutterwave[id],
			}),
		};
	},
}));

const seen: { path: string; body: any }[] = [];
let server: Server;

beforeAll(async () => {
	server = createServer((req, res) => {
		let raw = "";
		req.on("data", chunk => (raw += chunk));
		req.on("end", () => {
			const path = req.url ?? "";
			seen.push({ path, body: raw ? JSON.parse(raw) : null });
			const send = (body: unknown, status = 200) => {
				res.statusCode = status;
				res.setHeader("content-type", "application/json");
				res.end(JSON.stringify(body));
			};
			const verify = "/transaction/verify/";
			if (path.startsWith(verify)) {
				const data = world.paystack[
					decodeURIComponent(path.slice(verify.length))
				] as unknown;
				return data
					? send({ status: true, data })
					: send({ status: false, message: "Transaction not found" }, 400);
			}
			// anything else of Paystack's answers like a payment, so that reaching it would be visible
			if (
				path.startsWith("/transaction/") ||
				path.startsWith("/transfer/") ||
				path === "/transaction"
			)
				return send({
					status: true,
					data: payment({ reference: "ANOTHER-ENDPOINT" }),
				});
			if (path === "/api/v1/direct/cables-packages")
				return send({
					data: { dstv: [{ name: "Premium", code: "PREM", price: 29500 }] },
				});
			if (path === "/api/v1/direct/education")
				return send({ data: [{ type: "WAEC", price: 3500 }] });
			if (path.endsWith("/wallet/manage-wallet-balance"))
				return send({ data: { available: 1e9 } });
			return send({ code: 200, data: { reference: "PRV-1", message: "ok" } });
		});
	});
	await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
	const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	process.env.PAYSTACK_API_ENDPOINT = origin;
	process.env.PROVIDER_API_ENDPOINT = origin;
	process.env.BACKEND_ENDPOINT = origin;
});
afterAll(() => new Promise<void>(done => server.close(() => done())));

let app: typeof import("@/server/http/app");
let hmacSha512: typeof import("@/server/lib/webhook").hmacSha512;
let User: any, Wallet: any, UseCase: any, Pending: any, Notification: any;

beforeAll(async () => {
	app = await import("@/server/http/app");
	({ hmacSha512 } = await import("@/server/lib/webhook"));
	User = await dataModel("user");
	Wallet = await dataModel("wallet");
	UseCase = await dataModel("use-case");
	Pending = await dataModel("pending-history");
	Notification = await dataModel("notification");
	await UseCase.create({
		fundWallet: "enable",
		fundWalletPaystack: "enable",
		fundWalletFlutterwave: "enable",
		autoFund: "enable",
		cables: "enable",
		education: "enable",
		cardFundingMini: 100,
		cardFundingMax: 50000,
	});
});
beforeEach(() => {
	world.paystack = {};
	world.flutterwave = {};
	seen.length = 0;
});

let n = 0;
const person = async (available = 100_000) => {
	n += 1;
	const user = await User.create({
		firstName: "Pay",
		lastName: `Person${n}`,
		email: `pay${n}@example.test`,
		telephone: `0807000${String(n).padStart(4, "0")}`,
		bvn: `6600${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `PAY${n}`,
	});
	await Wallet.create({ user: user._id, wallet_id: `W-PAY-${n}`, available });
	return user;
};
const balance = async (user: any) =>
	Number((await Wallet.findOne({ user: user._id })).available);

let ip = 0;
const send = async (
	method: string,
	path: string,
	raw: string,
	headers: Record<string, string> = {}
) => {
	const res = await app.handleApi(
		new Request(`http://localhost:3100/api/v1${path}`, {
			method,
			headers: {
				"content-type": "application/json",
				"x-real-ip": `10.7.${Math.floor(++ip / 250)}.${(ip % 250) + 1}`,
				...headers,
			},
			body: raw,
		})
	);
	return { status: res.status, body: await res.json().catch(() => null) };
};
const as = (
	user: any,
	path: string,
	body: unknown,
	headers: Record<string, string> = {}
) =>
	send("POST", path, JSON.stringify(body), {
		Authorization: jwt.sign(
			{ id: String(user._id) },
			process.env.ACCESS_TOKEN_SECRET!
		),
		...headers,
	});

let agent: any;
beforeAll(async () => {
	agent = await person(0);
	await User.updateOne({ _id: agent._id }, { privilege: "agent" });
});
const approve = async (record: any) =>
	(
		await send("PUT", `/wallet/manage-pending-history/${record._id}`, "{}", {
			Authorization: jwt.sign(
				{ id: String(agent._id) },
				process.env.ACCESS_TOKEN_SECRET!
			),
		})
	).status;
const fundingOf = (user: any) => Pending.findOne({ user: user._id });

/** A successful Paystack verification: 5,000 naira (in kobo), 100 of it fees. */
const payment = (over: Record<string, unknown> = {}) => ({
	status: "success",
	reference: "PSK-1",
	currency: "NGN",
	amount: 500_000,
	fees: 10_000,
	gateway_response: "Successful",
	customer: { email: "someone@example.test" },
	...over,
});
/** A successful Flutterwave verification: 5,000 naira, 100 of it fees. */
const charge = (over: Record<string, unknown> = {}) => ({
	id: 7001,
	status: "successful",
	flw_ref: "FLW-1",
	tx_ref: "plain",
	currency: "NGN",
	amount: 5000,
	app_fee: 100,
	amount_settled: 4900,
	payment_type: "card",
	processor_response: "Approved",
	customer: { email: "someone@example.test" },
	...over,
});

describe("a Paystack payment reported from the app", () => {
	const report = (user: any, reference: string) =>
		as(user, "/wallet/manage-paystack", { reference });

	it("funds the wallet of the person who paid", async () => {
		const me = await person(0);
		world.paystack["DATAARENAWHW01-OK"] = payment({
			reference: "DATAARENAWHW01-OK",
			customer: { email: me.email.toUpperCase() },
		});
		expect((await report(me, "DATAARENAWHW01-OK")).status).toBe(200);
		expect(await balance(me)).toBe(4900);
	});

	it.each([
		"../../transfer/TRF_1",
		"../4099123",
		"..",
		"a/b",
		"ref?x=1",
		"ref#x",
		"%2e%2e%2ftransfer",
	])(
		"never turns the reference %s into another Paystack address",
		async reference => {
			const me = await person(0);
			const r = await report(me, reference);
			expect(r.status).toBe(400);
			expect(
				seen.filter(s => !s.path.startsWith("/transaction/verify/"))
			).toEqual([]);
			expect(await balance(me)).toBe(0);
		}
	);

	it.each([
		[
			"another person's payment",
			{ customer: { email: "victim@example.test" } },
		],
		["a payment with no customer", { customer: undefined }],
		["a payment in another currency", { currency: "XOF" }],
		["an answer about another reference", { reference: "PSK-OTHER" }],
	])("does not fund a wallet from %s", async (_what, over) => {
		const me = await person(0);
		const reference = `PSK-${me._id}`;
		world.paystack[reference] = payment({
			reference,
			customer: { email: me.email },
			...over,
		});
		const r = await report(me, reference);
		expect(r.status).toBe(400);
		expect(await balance(me)).toBe(0);
	});
});

describe("a Flutterwave payment reported from the app", () => {
	const report = (user: any) =>
		as(user, "/wallet/manage-flutterwave", {
			flw_ref: "whatever-the-browser-says",
			transaction_id: "7001",
			amount: 5000,
		});

	it("funds the wallet of the person who paid", async () => {
		const me = await person(0);
		world.flutterwave["7001"] = charge({
			flw_ref: "FLW-OWN",
			customer: { email: me.email },
		});
		expect((await report(me)).status).toBe(200);
		expect(await balance(me)).toBe(4900);
	});

	it.each([
		[
			"another person's payment",
			{ customer: { email: "victim@example.test" } },
		],
		["a payment in another currency", { currency: "UGX" }],
		["an answer without the provider's reference", { flw_ref: "" }],
	])("does not fund a wallet from %s", async (_what, over) => {
		const me = await person(0);
		world.flutterwave["7001"] = charge({
			flw_ref: `FLW-${me._id}`,
			customer: { email: me.email },
			...over,
		});
		expect((await report(me)).status).toBe(400);
		expect(await balance(me)).toBe(0);
	});

	it("reads the address test mode rewrites, only while a test key is configured", async () => {
		const me = await person(0);
		world.flutterwave["7001"] = charge({
			flw_ref: "FLW-SANDBOX",
			customer: { email: `ravesb_0a1b2c3d_${me.email}` },
		});
		expect((await report(me)).status).toBe(400);
		vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "FLWSECK_TEST-it");
		expect((await report(me)).status).toBe(200);
		vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "FLWSECK-live-it");
		expect(await balance(me)).toBe(4900);
	});
});

describe("the Flutterwave webhook", () => {
	const deliver = (data: Record<string, unknown>) =>
		send(
			"POST",
			"/wallet/manage-webhook-flutterwave",
			JSON.stringify({ event: "charge.completed", data }),
			{ "verif-hash": "flw_hash_it" }
		);

	it("credits what Flutterwave confirms, not what the request says", async () => {
		const me = await person(0);
		world.flutterwave["7001"] = charge({
			flw_ref: "FLW-HOOK",
			customer: { email: me.email },
		});
		const r = await deliver({
			...charge({ flw_ref: "FLW-HOOK", customer: { email: me.email } }),
			amount: 9_000_000,
			app_fee: 0,
		});
		expect(r.status).toBe(200);
		expect(await balance(me)).toBe(4900);
	});

	it.each([
		["the payment is in another currency", { currency: "UGX" }, {}],
		["the confirmed payment is a different one", { flw_ref: "FLW-X" }, {}],
		["the request names another person", {}, { customer: "stranger" }],
	])("credits nothing when %s", async (_what, confirmed, asked) => {
		const me = await person(0);
		const stranger = await person(0);
		const own = { flw_ref: `FLW-${me._id}`, customer: { email: me.email } };
		world.flutterwave["7001"] = charge({ ...own, ...confirmed });
		await deliver({
			...charge(own),
			...("customer" in asked ? { customer: { email: stranger.email } } : {}),
		});
		// the last case still credits the person who paid, never the one the request names
		expect(await balance(stranger)).toBe(0);
		expect(await balance(me)).toBe("customer" in asked ? 4900 : 0);
	});
});

describe("the Paystack webhook", () => {
	const deliver = (data: Record<string, unknown>) => {
		const raw = JSON.stringify({ event: "charge.success", data });
		return send("POST", "/wallet/manage-webhook", raw, {
			"x-paystack-signature": hmacSha512("sk_it", raw),
		});
	};

	it("does not treat another currency's figures as naira", async () => {
		const me = await person(0);
		const r = await deliver(
			payment({
				reference: "PSK-XOF",
				currency: "XOF",
				customer: { email: me.email },
			})
		);
		expect(r.status).toBe(200);
		expect(await balance(me)).toBe(0);
		await deliver(
			payment({ reference: "PSK-NGN", customer: { email: me.email } })
		);
		expect(await balance(me)).toBe(4900);
	});
});

describe("the referral bonus on card funding", () => {
	beforeAll(async () => {
		await UseCase.updateOne(
			{},
			{
				referralBonus: "enable",
				referralBonusType: "wallet",
				referralBonusFixed: "fixed",
				referralBonusValue: 100,
				referralBonusLimit: 5,
			}
		);
	});

	/** somebody who joined on another person's referral */
	const referred = async () => {
		const referrer = await person(0);
		const friend = await person(0);
		const Referral = await dataModel("referral");
		await Referral.create({ user: friend._id, referee: referrer._id });
		return { referrer, friend };
	};
	const bonusOf = async (user: any) =>
		Number((await Wallet.findOne({ user: user._id })).referral ?? 0);

	it("is paid once when Paystack's webhook reports the payment first", async () => {
		const { referrer, friend } = await referred();
		const reference = `PSK-BONUS-${friend._id}`;
		const data = payment({ reference, customer: { email: friend.email } });
		world.paystack[reference] = data;
		const raw = JSON.stringify({ event: "charge.success", data });
		const hook = () =>
			send("POST", "/wallet/manage-webhook", raw, {
				"x-paystack-signature": hmacSha512("sk_it", raw),
			});
		expect((await hook()).status).toBe(200);
		await hook();
		await as(friend, "/wallet/manage-paystack", { reference });
		expect(await bonusOf(referrer)).toBe(100);
	});

	it("waits with a payment held for the limit, and is paid on approval", async () => {
		const { referrer, friend } = await referred();
		const reference = `PSK-BIG-BONUS-${friend._id}`;
		world.paystack[reference] = payment({
			reference,
			amount: 6_000_000,
			customer: { email: friend.email },
		});
		await as(friend, "/wallet/manage-paystack", { reference });
		expect(await bonusOf(referrer)).toBe(0);
		expect(await approve(await fundingOf(friend))).toBe(200);
		expect(await bonusOf(referrer)).toBe(100);
	});

	it("is paid when Flutterwave's webhook reports the payment", async () => {
		const { referrer, friend } = await referred();
		const paid = charge({
			flw_ref: `FLW-BONUS-${friend._id}`,
			customer: { email: friend.email },
		});
		world.flutterwave["7001"] = paid;
		const r = await send(
			"POST",
			"/wallet/manage-webhook-flutterwave",
			JSON.stringify({ event: "charge.completed", data: paid }),
			{ "verif-hash": "flw_hash_it" }
		);
		expect(r.status).toBe(200);
		expect(await bonusOf(referrer)).toBe(100);
	});
});

describe("what a purchase charges", () => {
	const spent = async (user: any) => 100_000 - (await balance(user));
	const ordered = (path: string) =>
		seen.filter(s => s.path.endsWith(path)).at(-1)?.body;

	it.each(["DSTV ", "dstv2", "GOTV"])(
		"cables: the buyer cannot name the price for the type %j",
		async type => {
			const me = await person();
			const r = await as(me, "/cables/buy", {
				type,
				smartCardNo: "1234567890",
				productsCode: "PREM",
				packagename: "Premium",
				amount: 1,
			});
			expect(r.status).toBe(400);
			expect(ordered("/cables/buy")).toBeUndefined();
			expect(await spent(me)).toBe(0);
		}
	);

	it("cables: STARTIMES, which has no packages, still takes the buyer's amount", async () => {
		const me = await person();
		const r = await as(me, "/cables/buy", {
			type: "STARTIMES",
			smartCardNo: "1234567890",
			amount: 900,
		});
		expect(r.status).toBe(200);
		expect(await spent(me)).toBe(900);
	});

	it.each(["0.1", "1.5", "-1", "0", "1e3", "0x2"])(
		"education: %s pins cannot be bought",
		async numberOfPin => {
			const me = await person();
			const r = await as(me, "/education/buy", { type: "WAEC", numberOfPin });
			expect(r.status).toBe(400);
			expect(ordered("/education/buy")).toBeUndefined();
			expect(await spent(me)).toBe(0);
		}
	);

	it("education: whole pins are charged one price each", async () => {
		const me = await person();
		const r = await as(me, "/education/buy", { type: "WAEC", numberOfPin: 2 });
		expect(r.status).toBe(200);
		expect(await spent(me)).toBe(7000);
	});

	const pins = (
		user: any,
		over: object,
		headers: Record<string, string> = {}
	) =>
		as(
			user,
			"/airtime_pin/buy",
			{ network: "MTN", amount: "100", quantity: "2", name: "x", ...over },
			headers
		);

	it.each(["0.5", "1.5", "-2", "0", "1e3", "0x10"])(
		"airtime pins: %s cards cannot be bought",
		async quantity => {
			const me = await person();
			const r = await pins(me, { quantity });
			expect(r.status).toBe(400);
			expect(ordered("/airtime_pin/buy")).toBeUndefined();
			expect(await spent(me)).toBe(0);
		}
	);

	it("airtime pins: a request sent again under the same key is charged once", async () => {
		const me = await person();
		const key = { "Idempotency-Key": "airtime-pin-order-1" };
		expect((await pins(me, {}, key)).status).toBe(200);
		expect((await pins(me, {}, key)).status).toBe(200);
		expect(await spent(me)).toBe(200);
	});
});

// A card payment above the agent's maximum (50,000 here) has already been paid, so it is recorded and waits for the
// agent. The app and the webhooks give the same result, whichever records the payment first.
describe("a card payment above the card funding limit", () => {
	const HELD = "above the card funding limit";

	/** 60,000 naira paid, 1,000 of it fees */
	const large = (over: Record<string, unknown>) =>
		payment({ amount: 6_000_000, fees: 100_000, ...over });
	const paystackHook = (data: Record<string, unknown>) => {
		const raw = JSON.stringify({ event: "charge.success", data });
		return send("POST", "/wallet/manage-webhook", raw, {
			"x-paystack-signature": hmacSha512("sk_it", raw),
		});
	};
	const monnifyHook = (eventData: Record<string, unknown>) => {
		const raw = JSON.stringify({
			eventType: "SUCCESSFUL_TRANSACTION",
			eventData: { paymentStatus: "PAID", currency: "NGN", ...eventData },
		});
		return send("POST", "/wallet/manage-webhook-monnify", raw, {
			"monnify-signature": hmacSha512("mk_it", raw),
		});
	};
	const big = (email: string, id: unknown) =>
		charge({
			flw_ref: `FLW-BIG-${id}`,
			amount: 60_000,
			app_fee: 1000,
			amount_settled: 59_000,
			customer: { email },
		});

	/** nothing has moved; the agent approves once, and the wallet gets what is left after fees */
	const waitsForTheAgent = async (user: any, provider: string) => {
		expect(await balance(user)).toBe(0);
		const record = await fundingOf(user);
		expect(record).toMatchObject({
			type: "card",
			action: "pending",
			provider,
		});
		expect(Number(record.amount)).toBe(59_000);
		expect(await approve(record)).toBe(200);
		expect(await balance(user)).toBe(59_000);
		expect(await approve(record)).toBe(400);
		expect(await balance(user)).toBe(59_000);
	};

	it("Paystack, from the app: waits, and the agent is told", async () => {
		const me = await person(0);
		const reference = `PSK-BIG-${me._id}`;
		world.paystack[reference] = large({
			reference,
			customer: { email: me.email },
		});
		const r = await as(me, "/wallet/manage-paystack", { reference });
		expect(r.status).toBe(200);
		expect(r.body.msg).toContain(HELD);
		const notice = await Notification.findOne({ user: me._id });
		expect(notice.recipients.map(String)).toContain(String(agent._id));
		await waitsForTheAgent(me, "paystack");
	});

	it("Paystack, webhook first: the app's report does not credit it either", async () => {
		const me = await person(0);
		const reference = `PSK-BIG-HOOK-${me._id}`;
		const data = large({ reference, customer: { email: me.email } });
		world.paystack[reference] = data;
		expect((await paystackHook(data)).status).toBe(200);
		const r = await as(me, "/wallet/manage-paystack", { reference });
		expect(r.body.msg).toContain(HELD);
		await waitsForTheAgent(me, "paystack");
	});

	it("Flutterwave, from the app: goes by what was paid, not what the browser says", async () => {
		const me = await person(0);
		world.flutterwave["7001"] = big(me.email, me._id);
		const r = await as(me, "/wallet/manage-flutterwave", {
			flw_ref: "x",
			transaction_id: "7001",
			amount: 5000,
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toContain(HELD);
		await waitsForTheAgent(me, "flutterwave");
	});

	it("Flutterwave, from the webhook: waits", async () => {
		const me = await person(0);
		const paid = big(me.email, me._id);
		world.flutterwave["7001"] = paid;
		const r = await send(
			"POST",
			"/wallet/manage-webhook-flutterwave",
			JSON.stringify({ event: "charge.completed", data: paid }),
			{ "verif-hash": "flw_hash_it" }
		);
		expect(r.status).toBe(200);
		await waitsForTheAgent(me, "flutterwave");
	});

	it.each(["CARD", "ACCOUNT_TRANSFER"])(
		"Monnify checkout paid by %s: waits, listed with the card payments",
		async paymentMethod => {
			const me = await person(0);
			const r = await monnifyHook({
				transactionReference: `MNFY-${me._id}`,
				amountPaid: 60_000,
				settlementAmount: 59_000,
				paymentMethod,
				customer: { email: me.email },
				product: { type: "WEB_SDK", reference: "plain" },
			});
			expect(r.status).toBe(200);
			await waitsForTheAgent(me, "monnify");
		}
	);

	it("a transfer into a Monnify reserved account is not a card payment", async () => {
		const me = await person(0);
		const wallet = await Wallet.findOne({ user: me._id });
		await monnifyHook({
			transactionReference: `MNFY-BANK-${me._id}`,
			amountPaid: 60_000,
			settlementAmount: 59_000,
			paymentMethod: "ACCOUNT_TRANSFER",
			product: { type: "RESERVED_ACCOUNT", reference: wallet.wallet_id },
		});
		expect(await balance(me)).toBe(59_000);
	});

	it("nor is a transfer into a Paystack dedicated account", async () => {
		const me = await person(0);
		await paystackHook(
			large({
				reference: `PSK-DVA-${me._id}`,
				channel: "dedicated_nuban",
				customer: { email: me.email },
			})
		);
		expect(await balance(me)).toBe(59_000);
	});

	it("a payment of the maximum itself is credited, with Paystack's fee on top of it", async () => {
		const me = await person(0);
		await paystackHook(
			payment({
				reference: `PSK-MAX-${me._id}`,
				requested_amount: 5_000_000,
				amount: 5_175_000,
				fees: 175_000,
				customer: { email: me.email },
			})
		);
		expect(await balance(me)).toBe(50_000);
	});

	it("an unknown payer leaves no record behind, over the limit or not", async () => {
		const before = await Pending.countDocuments();
		const r = await paystackHook(
			large({
				reference: "PSK-NOBODY",
				customer: { email: "nobody@example.test" },
			})
		);
		expect(r.status).toBe(500);
		expect(await Pending.countDocuments()).toBe(before);
	});
});

describe("the Paystack webhook with auto funding off", () => {
	beforeAll(() => UseCase.updateOne({}, { autoFund: "disable" }));
	afterAll(() => UseCase.updateOne({}, { autoFund: "enable" }));

	it("holds the payment for the agent, as the app does", async () => {
		const me = await person(0);
		const data = payment({
			reference: `PSK-OFF-${me._id}`,
			customer: { email: me.email },
		});
		const raw = JSON.stringify({ event: "charge.success", data });
		const r = await send("POST", "/wallet/manage-webhook", raw, {
			"x-paystack-signature": hmacSha512("sk_it", raw),
		});
		expect(r.status).toBe(200);
		expect(await balance(me)).toBe(0);
		expect(await approve(await fundingOf(me))).toBe(200);
		expect(await balance(me)).toBe(4900);
	});
});

// A signature says who sent a Monnify event, not that anyone paid: only a naira collection that reports the money
// received funds a wallet.
describe("what a Monnify event has to report before it funds a wallet", () => {
	const deliver = (
		user: any,
		over: Record<string, unknown> = {},
		eventType = "SUCCESSFUL_TRANSACTION"
	) => {
		const raw = JSON.stringify({
			eventType,
			eventData: {
				transactionReference: `MNFY-SAYS-${user._id}`,
				amountPaid: 3000,
				settlementAmount: 2990,
				paymentStatus: "PAID",
				currency: "NGN",
				paymentMethod: "CARD",
				customer: { email: user.email },
				product: { type: "WEB_SDK", reference: "plain" },
				...over,
			},
		});
		return send("POST", "/wallet/manage-webhook-monnify", raw, {
			"monnify-signature": hmacSha512("mk_it", raw),
		});
	};
	/** answered 200, so that it is not sent again, with nothing moved and nothing written */
	const passedOver = async (user: any, answer: { status: number }) => {
		expect(answer.status).toBe(200);
		expect(await balance(user)).toBe(0);
		expect(await fundingOf(user)).toBeNull();
	};

	it.each([
		"PENDING",
		"FAILED",
		"CANCELLED",
		"EXPIRED",
		"ABANDONED",
		"REVERSED",
		undefined,
	])("a payment reported as %s is not credited", async paymentStatus => {
		const me = await person(0);
		await passedOver(me, await deliver(me, { paymentStatus }));
	});

	it.each([
		"REJECTED_PAYMENT",
		"SUCCESSFUL_REFUND",
		"SETTLEMENT",
		"SUCCESSFUL_DISBURSEMENT",
	])("a %s event is not a collection", async eventType => {
		const me = await person(0);
		await passedOver(me, await deliver(me, {}, eventType));
	});

	it("nor is money in another currency credited", async () => {
		const me = await person(0);
		await passedOver(me, await deliver(me, { currency: "USD" }));
	});

	it.each(["PAID", "OVERPAID", "PARTIALLY_PAID"])(
		"%s: the wallet gets what arrived",
		async paymentStatus => {
			const me = await person(0);
			expect((await deliver(me, { paymentStatus })).status).toBe(200);
			expect(await balance(me)).toBe(2990);
		}
	);

	it("an event passed over does not stop the credit when the payment is later reported paid", async () => {
		const me = await person(0);
		await deliver(me, { paymentStatus: "PENDING" });
		await deliver(me);
		expect(await balance(me)).toBe(2990);
	});
});
