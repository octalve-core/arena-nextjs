import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";
import { emulateUnitOfWork } from "./helpers/unit-of-work";

/**
 * The product purchases that share src/server/services/purchase.service.ts: data, electricity, cables, education
 * and airtime PINs (airtime itself has tests/unit/airtime-buy.test.ts). Each is driven through its controller and
 * judged by FINAL STATE: the balances of in-memory wallets (guarded takes and adds, as the real repository does) and the records
 * written. No database, no provider.
 */
const s = vi.hoisted(() => ({
	wallets: {} as Record<string, any>,
	transactions: [] as any[],
	histories: [] as any[],
	usecase: [] as any[],
	settings: [] as any[],
	ownPlan: null as any,
	referral: null as any,
	catalogue: null as any,
	providerBalance: 1_000_000,
	historySaves: 0,
	failHistorySaveAt: 0,
	seq: 0,
	axiosGet: vi.fn(),
	axiosPost: vi.fn(),
}));
// what a failed unit of work puts back (there is no database here)
emulateUnitOfWork(s, ["wallets", "transactions", "histories"]);

// the wrong-PIN count is kept in PostgreSQL: here it is kept in memory
vi.mock("@/server/repositories/rate-limit.repository", async () => ({
	rateLimitRepository: (
		await import("@/server/lib/secret-gate")
	).memoryCounters(),
}));
vi.mock("@/server/repositories/wallet.repository", async importOriginal => {
	const { fakeWalletRepository } = await import("./helpers/repository-fakes");
	return {
		...(await importOriginal<object>()),
		walletRepository: fakeWalletRepository(
			(userId: unknown) => s.wallets[String(userId)]
		),
	};
});
vi.mock("@/server/repositories/transaction.repository", async () => {
	const { fakeRecords } = await import("./helpers/repository-fakes");
	return {
		transactionRepository: fakeRecords(() => s.transactions, {
			prefix: "t",
			next: () => ++s.seq,
			replace: list => (s.transactions = list),
		}),
	};
});
vi.mock("@/server/repositories/wallet-history.repository", async () => {
	const { fakeRecords } = await import("./helpers/repository-fakes");
	return {
		walletHistoryRepository: {
			...fakeRecords(() => s.histories, {
				prefix: "h",
				next: () => ++s.seq,
				beforeSave: () => {
					s.historySaves += 1;
					if (s.historySaves === s.failHistorySaveAt)
						throw new Error("history save failed");
				},
				replace: list => (s.histories = list),
			}),
			findReferralPayments: async (user: unknown, referee: unknown) =>
				s.histories.filter(
					h =>
						h.title === "referral" &&
						h.data?.user === String(user) &&
						h.data?.referee === String(referee)
				),
		},
	};
});
vi.mock("@/server/repositories/config.repository", () => ({
	configRepository: {
		useCase: async () => s.usecase?.[0],
		useCases: async () => s.usecase,
		settings: async () => s.settings?.[0],
		settingsList: async () => s.settings,
	},
}));
vi.mock("@/server/repositories/data-plan.repository", () => ({
	dataPlanRepository: { findByNetworkAndPlan: async () => s.ownPlan },
}));
vi.mock("@/server/repositories/referral.repository", () => ({
	referralRepository: { findByUser: async () => s.referral },
}));
vi.mock("axios", () => ({ default: { get: s.axiosGet, post: s.axiosPost } }));
vi.mock("bcryptjs", () => ({
	default: { compare: async (pin: string, hash: string) => pin === hash },
}));
vi.stubEnv("AGENT_ACCOUNT_NAME", "DataArena");
vi.stubEnv("PROVIDER_API_NAME", "honourworld");
vi.stubEnv("BACKEND_ENDPOINT", "http://self.test");

type Over = {
	userAuth?: string;
	userDomain?: string;
	privilege?: string;
};
const controllers = {
	"data/data": () => import("@/server/modules/data/data.controller"),
	"electricity/electricity": () =>
		import("@/server/modules/electricity/electricity.controller"),
	"cables/cables": () => import("@/server/modules/cables/cables.controller"),
	"education/education": () =>
		import("@/server/modules/education/education.controller"),
	"airtime/airtime": () =>
		import("@/server/modules/airtime/airtime.controller"),
};
const call = async (
	module: keyof typeof controllers,
	handler: string,
	body: object,
	over: Over = {}
) => {
	const controller: Record<string, any> = await controllers[module]();
	const res = new ApiResponse();
	await controller[handler](
		{
			body,
			user: {
				_id: "u1",
				email: "tunde@x.test",
				firstName: "Tunde",
				lastName: "Bello",
				privilege: over.privilege ?? "user",
			},
			userAuth: over.userAuth ?? "web",
			userDomain: over.userDomain ?? "live",
			deviceInfo: {},
			header: () => "token-abc",
		} as unknown as ApiRequest,
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};
const error = (r: { body: any }) => r.body?.error?.[0];
/**
 * What a web caller is answered with after a purchase: every field of the transaction record, and the caller
 * themselves as `user` (the API channel gets a compact answer instead). The record is spread into the answer, so
 * what the record holds is what the answer holds: nothing of the wallet or of a secret may be among it.
 */
const webAnswer = (r: { status: number; body: any }, type: string) => {
	expect(r.status).toBe(200);
	const data = r.body.data;
	expect(data).toMatchObject({
		type,
		status: true,
		user: { _id: "u1", email: "tunde@x.test" },
	});
	expect(String(data._id)).toMatch(/^t\d+$/);
	expect(data.item_id).toMatch(/\|TN\|/);
	expect(data.amount).toBeGreaterThan(0);
	expect(Object.keys(data)).not.toContain("toObject");
	expect(JSON.stringify(data)).not.toMatch(/password|wallet_pin|token-abc/);
};

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, "log").mockImplementation(() => {});
	s.wallets = {
		u1: {
			user: "u1",
			available: 10_000,
			commission: 50,
			test_available: 3_000,
			test_commission: 5,
		},
		referrer: { user: "referrer", referral: 100, test_referral: 0 },
	};
	s.transactions = [];
	s.histories = [];
	s.historySaves = 0;
	s.failHistorySaveAt = 0;
	s.seq = 0;
	s.referral = null;
	s.providerBalance = 1_000_000;
	s.usecase = [
		{
			data: "enable",
			mtnSme: "enable",
			electricity: "enable",
			cables: "enable",
			education: "enable",
		},
	];
	s.settings = [
		{
			electricityCommission: 1,
			cablesCommission: 2,
			educationCommission: 3,
			mtnCardCommission: 4,
		},
	];
	// the server reads its own catalogue endpoint (self.test) and the provider's balance (anything else)
	s.axiosGet.mockImplementation(async (url: string) =>
		url.startsWith("http://self.test")
			? { data: { data: s.catalogue } }
			: { data: { data: { available: s.providerBalance } } }
	);
	s.axiosPost.mockResolvedValue({
		data: { data: { reference: "PR-1", message: "Delivered", code: 200 } },
	});
});

const refuseAtProvider = () =>
	s.axiosPost.mockRejectedValue({
		message: "Request failed",
		response: {
			status: 422,
			data: {
				code: 422,
				error: [{ msg: "Number barred", param: "honourworld" }],
			},
		},
	});
const untouched = () => {
	expect(s.wallets.u1.available).toBe(10_000);
	expect(s.wallets.u1.commission).toBe(50);
	expect(s.transactions).toHaveLength(0);
	expect(s.histories).toHaveLength(0);
};

describe("data bundle", () => {
	const body = { network: "MTN", planId: 1, phone: "0803 111 2222" };
	const buy = (over?: Over, b: object = body) =>
		call("data/data", "buyDataPlan", b, over);
	beforeEach(() => {
		s.catalogue = [
			{
				name: "MTN_SME",
				network: "MTN",
				planId: 1,
				price: 130,
				validity: "30 days",
				allowance: "500MB",
			},
		];
		s.ownPlan = {
			price: 300,
			reseller_price: 280,
			topuser_price: 270,
			enabler: "enable",
		};
	});

	it("charges the agent's price, records the profit, and pays no commission", async () => {
		const r = await buy();
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"MTN Data purchase NGN 300.00 for 08031112222 | 30 days | 500MB was successful"
		);
		expect(s.wallets.u1.available).toBe(9_700);
		expect(s.wallets.u1.commission).toBe(50);
		expect(s.transactions[0]).toMatchObject({
			type: "data",
			transactionType: "MTN_SME",
			amount: 300,
			profit: 170,
			prevBalance: 10_000,
			balance: 9_700,
			reference: "PR-1",
			provider: "honourworld",
		});
		expect(s.transactions[0].item_id).toMatch(/^DATAARENA\|TN\|D\|01\|/);
		expect(s.histories.map(h => [h.usage, h.amount, h.balance])).toEqual([
			["data", 300, 9_700],
		]);
		expect(s.axiosPost.mock.calls[0][1]).toEqual({
			phone: "08031112222",
			network: "MTN",
			planId: 1,
		});
		// the catalogue is read from this server's configured origin with the caller's token (ISS-0028)
		expect(s.axiosGet.mock.calls[0][0]).toBe(
			"http://self.test/api/v1/direct/data"
		);
	});

	it("a web caller is answered with the whole transaction, and themselves as the user", async () => {
		webAnswer(await buy(), "data");
	});

	it("a reseller and a top user pay their own price; the agent pays the provider's", async () => {
		await buy({ privilege: "reseller" });
		expect(s.wallets.u1.available).toBe(10_000 - 280);
		await buy({ privilege: "topuser" });
		expect(s.wallets.u1.available).toBe(10_000 - 280 - 270);
		await buy({ privilege: "agent" });
		expect(s.wallets.u1.available).toBe(10_000 - 280 - 270 - 130);
	});

	it("refuses a plan the provider does not list, a family switched off, and a plan the agent has not priced or has disabled", async () => {
		expect(error(await buy({}, { ...body, planId: 9 })).msg).toBe(
			"Data Plan not found(1)"
		);
		s.usecase[0].mtnSme = "disable";
		expect(error(await buy())).toMatchObject({ param: "MTN_SME" });
		s.usecase[0].mtnSme = "enable";
		s.ownPlan = null;
		expect(error(await buy()).msg).toBe("Data Plan not found(2)");
		s.ownPlan = { price: 300, enabler: "disable" };
		expect(error(await buy())).toMatchObject({ param: "data" });
		s.usecase[0].data = "disable";
		expect(error(await buy())).toMatchObject({ param: "data" });
		untouched();
		expect(s.axiosPost).not.toHaveBeenCalled();
	});

	it("a provider refusal refunds in full, keeps a FAILED transaction and returns the provider's reason", async () => {
		refuseAtProvider();
		const r = await buy();
		expect(r.status).toBe(400);
		expect(r.body).toMatchObject({
			code: 422,
			error: [{ msg: "Number barred", param: "honourworld" }],
		});
		expect(r.body.reference).toMatch(/\|TN\|D\|/);
		expect(s.wallets.u1.available).toBe(10_000);
		expect(s.transactions).toHaveLength(1);
		expect(s.transactions[0]).toMatchObject({
			status: false,
			code: 422,
			statusText: "Number barred",
			amount: 300,
			prevBalance: 10_000,
			balance: 10_000,
		});
		expect(s.histories).toHaveLength(0);
	});

	it("with 500 in the wallet, exactly one of two 300 purchases goes through", async () => {
		s.wallets.u1.available = 500;
		const results = await Promise.all([buy(), buy()]);
		expect(results.map(r => r.status).sort()).toEqual([200, 400]);
		expect(s.wallets.u1.available).toBe(200);
		expect(s.transactions).toHaveLength(1);
	});

	it("test domain: only the test balance moves and the provider is never called", async () => {
		const r = await buy({ userDomain: "test" });
		expect(r.status).toBe(200);
		expect(s.wallets.u1.test_available).toBe(2_700);
		expect(s.wallets.u1.available).toBe(10_000);
		expect(s.axiosPost).not.toHaveBeenCalled();
	});

	describe("referral bonus", () => {
		beforeEach(() => {
			s.referral = { user: "u1", referee: "referrer" };
			Object.assign(s.usecase[0], {
				referralBonus: "enable",
				referralBonusType: "transaction",
				referralBonusFixed: "percentage",
				referralBonusValue: 10,
				referralBonusLimit: 2,
			});
		});

		it("pays the referrer a percentage of the purchase, with a history that matches the balance", async () => {
			await buy();
			expect(s.wallets.referrer.referral).toBe(130); // 10% of 300
			const bonus = s.histories.find(h => h.title === "referral");
			expect(bonus).toMatchObject({
				user: "referrer",
				amount: 30,
				prevBalance: 100,
				balance: 130,
				type: "credit",
				description: "Referral bonus for user Bello Tunde",
				data: { user: "u1", referee: "referrer", type: "data" },
			});
			expect(bonus.item_id).toMatch(/^WH\|R\|01\|/);
		});

		it("stops at the agent's limit per referred person", async () => {
			await buy();
			await buy();
			await buy();
			expect(s.wallets.referrer.referral).toBe(100 + 30 + 30);
		});

		it("pays nothing for a purchase nobody has confirmed, which keeps its margin", async () => {
			s.axiosPost.mockRejectedValue({ code: "ECONNRESET" });
			const r = await buy();
			expect(r.status).toBe(200);
			expect(s.wallets.referrer.referral).toBe(100);
			expect(s.transactions[0]).toMatchObject({
				status: false,
				charged: true,
				profit: 170, // price 300, the provider's 130
			});
		});

		it("pays nothing when bonuses are off or are for wallet funding", async () => {
			s.usecase[0].referralBonusType = "wallet";
			await buy();
			s.usecase[0].referralBonusType = "transaction";
			s.usecase[0].referralBonus = "disable";
			await buy();
			expect(s.wallets.referrer.referral).toBe(100);
		});

		it("a bonus that cannot be recorded is taken back, and never undoes the customer's purchase", async () => {
			s.failHistorySaveAt = 2; // 1 = the purchase's wallet history, 2 = the referrer's bonus
			const r = await buy();
			expect(r.status).toBe(200);
			expect(s.wallets.u1.available).toBe(9_700);
			expect(s.transactions).toHaveLength(1);
			expect(s.wallets.referrer.referral).toBe(100);
		});
	});
});

describe("electricity bill", () => {
	const body = {
		type: "PREPAID",
		disco: "ikeja-electric",
		phoneNumber: "0803 111 2222",
		amount: "2000",
		meterNo: "45012345678",
	};
	const buy = (over?: Over, b: object = body) =>
		call("electricity/electricity", "buyElectricyPlan", b, over);
	beforeEach(() => {
		s.catalogue = [{ disco: "ikeja-electric" }, { disco: "eko-electric" }];
	});

	it("charges the amount, records it and pays the commission", async () => {
		const r = await buy();
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"ikeja-electric prepaid electricity purchase NGN 2,000.00 for 45012345678 was successful"
		);
		expect(s.wallets.u1.available).toBe(8_000);
		expect(s.wallets.u1.commission).toBe(50 + 20); // 1% of 2,000
		expect(s.transactions[0]).toMatchObject({
			type: "electricity",
			transactionType: "ikeja-electric",
			amount: 2_000,
			prevBalance: 10_000,
			balance: 8_000,
		});
		expect(s.transactions[0].item_id).toMatch(/\|TN\|E\|01\|/);
		expect(
			s.histories.map(h => [h.usage, h.title ?? "wallet", h.amount, h.balance])
		).toEqual([
			["electricity", "wallet", 2_000, 8_000],
			["electricity", "commission", 20, 70],
		]);
		expect(s.axiosPost.mock.calls[0][1]).toMatchObject({
			phoneNumber: "08031112222",
			meterNo: "45012345678",
		});
	});

	it("a web caller is answered with the whole transaction, and themselves as the user", async () => {
		webAnswer(await buy(), "electricity");
	});

	it("api callers get the token and units", async () => {
		s.axiosPost.mockResolvedValue({
			data: { data: { token: "4821-9937", unit: "24.5kWh", message: "ok" } },
		});
		const r = await buy({ userAuth: "api" });
		expect(r.body.data).toMatchObject({
			code: 200,
			token: "4821-9937",
			unit: "24.5kWh",
			type: "electricity",
		});
	});

	it("refuses a non-positive amount, an unknown company and an empty wallet", async () => {
		expect(error(await buy({}, { ...body, amount: 0 }))).toMatchObject({
			param: "amount",
		});
		expect(error(await buy({}, { ...body, disco: "nowhere" })).msg).toBe(
			"Electricity Plan not found"
		);
		s.wallets.u1.available = 1_999;
		expect(error(await buy())).toMatchObject({ param: "wallet" });
		s.wallets.u1.available = 10_000;
		s.providerBalance = 100;
		expect(error(await buy())).toMatchObject({ param: "provider_balance" });
		untouched();
	});

	it("a provider refusal answers with code 300 when the provider gave none", async () => {
		s.axiosPost.mockRejectedValue({
			message: "boom",
			response: { status: 400, data: {} },
		});
		const r = await buy();
		expect(r.status).toBe(400);
		expect(r.body.code).toBe(300);
		expect(s.wallets.u1.available).toBe(10_000);
		expect(s.transactions[0]).toMatchObject({ status: false, code: 300 });
	});

	it("when the commission cannot be recorded, the delivered purchase stays pending: never refunded", async () => {
		s.failHistorySaveAt = 2;
		const r = await buy();
		expect(r.status).toBe(200);
		expect(r.body.msg).toContain("is pending confirmation");
		expect(s.wallets.u1.available).toBeLessThan(10_000);
		expect(s.wallets.u1.commission).toBe(50);
		expect(s.transactions).toHaveLength(1);
		expect(s.transactions[0]).toMatchObject({ status: false, charged: true });
	});
});

describe("cable subscription", () => {
	const body = {
		type: "DSTV",
		smartCardNo: "7012345678",
		productsCode: "DSTV-1",
		packagename: "DStv Padi",
	};
	const buy = (over?: Over, b: object = body) =>
		call("cables/cables", "buyCablesPlan", b, over);
	beforeEach(() => {
		s.catalogue = {
			dstv: [{ code: "DSTV-1", name: "DStv Padi", price: 2_950 }],
			startimes: "amount",
		};
	});

	it("charges the package's catalogue price (not what the caller sent) and pays the commission as cables", async () => {
		const r = await buy({}, { ...body, amount: 1 });
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"DSTV cables purchase NGN 2,950.00 of DStv Padi to 7012345678 was successful"
		);
		expect(s.wallets.u1.available).toBe(7_050);
		expect(s.wallets.u1.commission).toBe(50 + 59); // 2% of 2,950
		expect(s.transactions[0]).toMatchObject({ type: "cables", amount: 2_950 });
		expect(s.histories.map(h => [h.usage, h.title ?? "wallet"])).toEqual([
			["cables", "wallet"],
			["cables", "commission"],
		]);
		expect(s.axiosPost.mock.calls[0][1]).toMatchObject({ amount: 2_950 });
	});

	it("a web caller is answered with the whole transaction, and themselves as the user", async () => {
		webAnswer(await buy(), "cables");
	});

	it("a company without packages takes the amount the customer names", async () => {
		const r = await buy(
			{},
			{ type: "STARTIMES", smartCardNo: "0211", amount: 1_900 }
		);
		expect(r.status).toBe(200);
		expect(s.wallets.u1.available).toBe(8_100);
		expect(
			error(await buy({}, { type: "STARTIMES", smartCardNo: "0211" }))
		).toMatchObject({ param: "amount" });
	});

	it("lists what is missing, and refuses a package that is not in the catalogue", async () => {
		const r = await buy({}, { type: "DSTV", smartCardNo: "7012345678" });
		expect(r.body.error.map((e: any) => e.param)).toEqual([
			"productsCode",
			"packagename",
		]);
		expect(error(await buy({}, { ...body, productsCode: "X" }))).toMatchObject({
			msg: "Cable Plan not found",
			param: "cables",
		});
		untouched();
	});
});

describe("education PINs", () => {
	const body = { type: "WAEC", numberOfPin: 2 };
	const buy = (over?: Over, b: object = body) =>
		call("education/education", "buyEducationPlan", b, over);
	beforeEach(() => {
		s.catalogue = [
			{ type: "waec", price: 3_500 },
			{ type: "jamb", price: 4_700 },
		];
		s.axiosPost.mockResolvedValue({
			data: { data: { reference: "ED-1", data_pin: ["WRN-1", "WRN-2"] } },
		});
	});

	it("charges the unit price times the number of PINs and returns them", async () => {
		const r = await buy({ userAuth: "api" });
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"WAEC Education purchase NGN 3,500.00 for 2 pin(s) was successful"
		);
		expect(r.body.data.data_pin).toEqual(["WRN-1", "WRN-2"]);
		expect(s.wallets.u1.available).toBe(3_000);
		expect(s.wallets.u1.commission).toBe(50 + 210); // 3% of 7,000
		expect(s.transactions[0]).toMatchObject({
			type: "education",
			amount: 7_000,
		});
		expect(s.transactions[0].properties).toMatchObject({
			amount: 3_500,
			mainAmount: 7_000,
		});
		// the provider's balance is not consulted for education: only the catalogue is read
		expect(s.axiosGet).toHaveBeenCalledTimes(1);
	});

	it("a web caller is answered with the whole transaction, and themselves as the user", async () => {
		webAnswer(await buy(), "education");
	});

	it("JAMB needs a valid sub type and a profile id; the number of PINs must be positive", async () => {
		expect(
			error(await buy({}, { type: "JAMB", numberOfPin: 1, subType: "x" }))
		).toMatchObject({ param: "subType", suggestions: ["utme", "de"] });
		expect(
			error(await buy({}, { type: "JAMB", numberOfPin: 1, subType: "UTME" }))
		).toMatchObject({ param: "jambID" });
		expect(
			error(await buy({}, { type: "WAEC", numberOfPin: 0 }))
		).toMatchObject({ param: "numberOfPin" });
		const unknown = await buy({}, { type: "GCE", numberOfPin: 1 });
		expect(unknown.status).toBe(404);
		untouched();
	});
});

describe("airtime PINs", () => {
	const body = { name: "Ada", network: "MTN", amount: 500, quantity: 4 };
	const buy = (over?: Over, b: object = body) =>
		call("airtime/airtime", "generateAirtimePin", b, over);

	it("charges value times quantity and pays the card commission", async () => {
		const r = await buy();
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"MTN Airtime pin purchase of NGN 2,000.00 for quantity: 4 successful"
		);
		expect(s.wallets.u1.available).toBe(8_000);
		expect(s.wallets.u1.commission).toBe(50 + 80); // mtnCardCommission 4%
		expect(s.transactions[0]).toMatchObject({
			type: "airtime_pin",
			transactionType: "MTN_AIRTIME_PIN",
			amount: 2_000,
		});
		expect(s.transactions[0].item_id).toMatch(/\|TN\|AP\|01\|/);
	});

	it("refuses an unknown network, and a non-positive value or quantity", async () => {
		expect(error(await buy({}, { ...body, network: "ZAIN" }))).toMatchObject({
			param: "network",
		});
		expect(error(await buy({}, { ...body, amount: 0 }))).toMatchObject({
			param: "amount",
		});
		expect(error(await buy({}, { ...body, quantity: 0 }))).toMatchObject({
			param: "quantity",
		});
		s.wallets.u1.available = 1_999;
		expect(error(await buy())).toMatchObject({ param: "wallet" });
		s.wallets.u1.available = 10_000;
		untouched();
	});

	it("a wallet PIN is required in the app and not for API callers", async () => {
		s.wallets.u1.wallet_pin = "1234";
		expect(error(await buy())).toMatchObject({ param: "wallet_pin" });
		expect(error(await buy({}, { ...body, pin: "0000" })).msg).toBe(
			"Invalid wallet pin"
		);
		expect((await buy({}, { ...body, pin: "1234" })).status).toBe(200);
		expect((await buy({ userAuth: "api" })).status).toBe(200);
	});
});
