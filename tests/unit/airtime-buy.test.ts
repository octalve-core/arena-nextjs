import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";
import { emulateUnitOfWork } from "./helpers/unit-of-work";

/**
 * Characterization tests for POST /api/v1/airtime/buy (buyAirtimePlan). They assert FINAL STATE (the wallet's
 * balances and the records written), not which calls were made, so they hold across the services/repositories
 * refactor (ADR 0006). A stateful in-memory wallet emulates the Mongo update operators the code uses ($inc,
 * $gte guards, plain sets). No database, no provider.
 */
const s = vi.hoisted(() => {
	const state = {
		wallet: {} as any,
		transactions: [] as any[],
		histories: [] as any[],
		usecase: [] as any[],
		settings: [] as any[],
		failHistorySaveAt: 0,
		historySaves: 0,
		axiosGet: vi.fn(),
		axiosPost: vi.fn(),
		seq: 0,
	};
	return state;
});
// what a failed unit of work puts back (there is no database here)
emulateUnitOfWork(s, ["wallet", "transactions", "histories"]);

const applyUpdate = (wallet: any, update: any) => {
	if (update.$inc)
		for (const [k, v] of Object.entries(update.$inc))
			wallet[k] = Number(wallet[k] ?? 0) + Number(v);
	const { $inc, $set, ...plain } = update;
	Object.assign(wallet, $set ?? {}, plain);
};

vi.mock("@/server/models/wallet.model", () => ({
	default: {
		findOne: async () => ({ ...s.wallet }),
		findOneAndUpdate: async (filter: any, update: any) => {
			for (const [k, cond] of Object.entries(filter)) {
				if (
					k !== "user" &&
					cond &&
					typeof cond === "object" &&
					"$gte" in (cond as any) &&
					!(s.wallet[k] >= (cond as any).$gte)
				)
					return null;
			}
			applyUpdate(s.wallet, update);
			return { ...s.wallet };
		},
	},
}));
vi.mock("@/server/models/transaction.model", () => ({
	default: Object.assign(
		class {
			_id: string;
			constructor(d: any) {
				Object.assign(this, d);
				this._id = `t${++s.seq}`;
			}
			get _doc() {
				return { ...this };
			}
			save() {
				s.transactions.push(this);
				return Promise.resolve(this);
			}
		},
		{
			find: async () => [],
			findByIdAndDelete: async (id: string) => {
				s.transactions = s.transactions.filter(t => t._id !== id);
			},
		}
	),
}));
vi.mock("@/server/models/wallet-history.model", () => ({
	default: Object.assign(
		class {
			_id: string;
			constructor(d: any) {
				Object.assign(this, d);
				this._id = `h${++s.seq}`;
			}
			save() {
				s.historySaves += 1;
				if (s.failHistorySaveAt && s.historySaves === s.failHistorySaveAt)
					return Promise.reject(new Error("history save failed"));
				s.histories.push(this);
				return Promise.resolve(this);
			}
		},
		{
			find: async () => [],
			findByIdAndDelete: async (id: string) => {
				s.histories = s.histories.filter(h => h._id !== id);
			},
		}
	),
}));
vi.mock("@/server/models/settings.model", () => ({
	default: { find: async () => s.settings },
}));
vi.mock("@/server/models/use-case.model", () => ({
	default: { find: async () => s.usecase },
}));
vi.mock("axios", () => ({ default: { get: s.axiosGet, post: s.axiosPost } }));
vi.stubEnv("AGENT_ACCOUNT_NAME", "DataArena");
vi.mock("bcryptjs", () => ({
	default: { compare: async (pin: string, hash: string) => pin === hash },
}));

const WALLET = {
	available: 10_000,
	commission: 50,
	test_available: 3_000,
	test_commission: 5,
	wallet_pin: undefined,
};
const body = { network: "mtn", amount: 1_000, phone: "0803 123 4567" };

const buy = async (
	over: { body?: object; userAuth?: string; userDomain?: string } = {}
) => {
	const { buyAirtimePlan } =
		await import("@/server/modules/airtime/airtime.controller");
	const res = new ApiResponse();
	await buyAirtimePlan(
		{
			body: { ...body, ...over.body },
			user: { _id: "u1", email: "ada@x.test" },
			userAuth: over.userAuth ?? "web",
			userDomain: over.userDomain ?? "live",
			deviceInfo: {},
		} as unknown as ApiRequest,
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, "log").mockImplementation(() => {});
	s.wallet = { ...WALLET };
	s.transactions = [];
	s.histories = [];
	s.historySaves = 0;
	s.failHistorySaveAt = 0;
	s.seq = 0;
	s.usecase = [{ airtime: "enable", airtimeMini: 50, airtimeMax: 5_000 }];
	s.settings = [{ mtnCommission: 2 }];
	s.axiosGet.mockResolvedValue({ data: { data: { available: 1_000_000 } } });
	s.axiosPost.mockResolvedValue({
		data: { data: { reference: "PR-1", message: "Airtime sent", code: 200 } },
	});
});

describe("refusals (nothing is charged)", () => {
	const untouched = () => {
		expect(s.wallet.available).toBe(10_000);
		expect(s.transactions).toHaveLength(0);
		expect(s.histories).toHaveLength(0);
		expect(s.axiosPost).not.toHaveBeenCalled();
	};

	it("the service switched off", async () => {
		s.usecase = [{ airtime: "disable" }];
		const r = await buy();
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({ param: "airtime" });
		untouched();
	});

	it("an unknown network lists the valid ones", async () => {
		const r = await buy({ body: { network: "vodafone" } });
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			param: "network",
			suggesstions: ["MTN", "AIRTEL", "GLO", "9MOBILE"],
		});
		untouched();
	});

	it("a non-positive amount, below the minimum, above the maximum", async () => {
		expect((await buy({ body: { amount: 0 } })).body.error[0].param).toBe(
			"amount"
		);
		const low = await buy({ body: { amount: 10 } });
		expect(low.body.error[0]).toMatchObject({ param: "airtimeMini" });
		expect(low.body.error[0].msg).toBe(
			"Minimum amount that can be initiated is NGN 50.00"
		);
		expect((await buy({ body: { amount: 9_000 } })).body.error[0].param).toBe(
			"airtimeMax"
		);
		untouched();
	});

	it("a wallet PIN: required, and must match (the API channel is exempt)", async () => {
		s.wallet.wallet_pin = "1234";
		expect((await buy()).body.error[0]).toMatchObject({
			msg: "Wallet transaction pin required",
			param: "wallet_pin",
		});
		expect((await buy({ body: { pin: "9999" } })).body.error[0]).toMatchObject({
			msg: "Invalid wallet pin",
		});
		untouched();
		expect((await buy({ body: { pin: "1234" } })).status).toBe(200);
		s.wallet = { ...WALLET, wallet_pin: "1234" };
		expect((await buy({ userAuth: "api" })).status).toBe(200);
	});

	it("not enough money in the wallet", async () => {
		const r = await buy({ body: { amount: 4_000 }, userDomain: "test" }); // test wallet holds 3,000
		expect(r.body.error[0]).toMatchObject({
			msg: "Insuffient wallet fund",
			param: "wallet",
		});
		s.wallet.available = 500;
		expect((await buy()).body.error[0]).toMatchObject({
			msg: "Insuffient wallet fund",
			param: "wallet",
		});
		expect(s.axiosPost).not.toHaveBeenCalled();
	});

	it("the provider's own balance is too low, or cannot be read", async () => {
		s.axiosGet.mockResolvedValue({ data: { data: { available: 10 } } });
		expect((await buy()).body.error[0]).toMatchObject({
			param: "provider_balance",
		});
		s.axiosGet.mockRejectedValue({
			message: "getaddrinfo ENOTFOUND",
			response: undefined,
		});
		const r = await buy();
		expect(r.body.error[0]).toMatchObject({
			msg: "Service currently unavailable, try again later",
			param: "provider",
		});
		untouched();
	});
});

describe("a successful purchase", () => {
	it("live: debits the wallet, records the transaction and both histories, credits the commission", async () => {
		const r = await buy();
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"Airtime purchase NGN 1,000.00 for 08031234567 was successful"
		);
		expect(s.wallet.available).toBe(9_000);
		expect(s.wallet.commission).toBe(50 + 20); // mtnCommission 2% of 1,000
		expect(s.transactions).toHaveLength(1);
		expect(s.transactions[0]).toMatchObject({
			type: "airtime",
			transactionType: "MTN_AIRTIME",
			amount: 1_000,
			reference: "PR-1",
			prevBalance: 10_000,
			balance: 9_000,
			code: 200,
			domain: "live",
		});
		expect(s.transactions[0].properties).toMatchObject({
			network: "MTN",
			phone: "08031234567",
		});
		expect(s.transactions[0].item_id).toMatch(/^DATAARENA\|TN\|A\|01\|/);
		expect(
			s.histories.map(h => [h.usage, h.title ?? "wallet", h.amount])
		).toEqual([
			["airtime", "wallet", 1_000],
			["airtime", "commission", 20],
		]);
		expect(s.axiosPost.mock.calls[0][1]).toMatchObject({
			phone: "08031234567",
			network: "MTN",
			amount: 1_000,
			type: "vtu",
		});
	});

	it("the default commission is 1% when the agent has set none", async () => {
		s.settings = [];
		await buy();
		expect(s.wallet.commission).toBe(50 + 10);
	});

	it("test domain: only the test balances move and the provider is never called", async () => {
		const r = await buy({ userDomain: "test" });
		expect(r.status).toBe(200);
		expect(s.wallet).toMatchObject({
			available: 10_000,
			test_available: 2_000,
			commission: 50,
			test_commission: 5 + 20,
		});
		expect(s.axiosPost).not.toHaveBeenCalled();
		expect(s.axiosGet).not.toHaveBeenCalled();
	});

	it("api channel: a compact answer; web: the whole transaction", async () => {
		const api = await buy({ userAuth: "api" });
		expect(api.body.data).toMatchObject({
			code: 200,
			description: expect.stringContaining("airtime purchase of NGN 1000"),
		});
		expect(Object.keys(api.body.data).sort()).toEqual([
			"code",
			"description",
			"message",
			"reference",
			"type",
		]);
		const web = await buy();
		expect(web.body.data).toMatchObject({ type: "airtime", amount: 1_000 });
	});
});

describe("the provider refuses the purchase", () => {
	it("the wallet is refunded in full, a FAILED transaction is kept, and the provider's reason is returned", async () => {
		s.axiosPost.mockRejectedValue({
			message: "boom",
			response: {
				data: {
					code: 400,
					reference: "PR-9",
					error: [{ msg: "Number not supported" }],
				},
			},
		});
		const r = await buy();
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Number not supported");
		expect(s.wallet.available).toBe(10_000); // debited, then refunded
		expect(s.wallet.commission).toBe(50); // no commission for a failed purchase
		expect(s.transactions).toHaveLength(1);
		expect(s.transactions[0]).toMatchObject({
			status: false,
			code: 400,
			statusText: "Number not supported",
			amount: 1_000,
		});
		expect(s.histories).toHaveLength(0);
	});
});

describe("the provider accepts the purchase but has not finished it (answer code 400)", () => {
	it("the person is charged once and the purchase is stored as PENDING, not successful", async () => {
		s.axiosPost.mockResolvedValue({
			data: {
				code: 400,
				data: {
					code: 400,
					reference: "PR-7",
					message: "Airtime purchase pending",
				},
			},
		});
		const r = await buy();
		expect(r.status).toBe(200);
		expect(s.wallet.available).toBe(9_000); // paid now, and only now
		expect(s.transactions).toHaveLength(1);
		expect(s.transactions[0]).toMatchObject({
			status: false, // not "successful": nobody is told it went through
			charged: true, // ...but the money is taken
			code: 400,
			amount: 1_000,
			statusText: "Airtime purchase pending",
		});
		expect(s.transactions[0].properties.resData.code).toBe(400);
	});

	it("a purchase the provider finished is stored as successful and charged", async () => {
		const r = await buy();
		expect(r.status).toBe(200);
		expect(s.transactions[0]).toMatchObject({
			status: true,
			charged: true,
			code: 200,
		});
	});

	it("a refusal is stored as failed and NOT charged (the money went back)", async () => {
		s.axiosPost.mockRejectedValue({
			message: "boom",
			response: { data: { code: 400, error: [{ msg: "Busy, retry later" }] } },
		});
		await buy();
		expect(s.wallet.available).toBe(10_000);
		expect(s.transactions[0]).toMatchObject({ status: false, charged: false });
	});
});

describe("something fails AFTER the provider delivered (a rollback)", () => {
	it("the commission history failing leaves the user charged nothing: balances restored, records removed", async () => {
		s.failHistorySaveAt = 2; // the commission history is the second wallet-history save
		const r = await buy();
		expect(r.status).toBe(500);
		expect(r.body.error[0].msg).toBe("Server Error: history save failed");
		expect(s.wallet.available).toBe(10_000);
		expect(s.wallet.commission).toBe(50);
		expect(s.transactions).toHaveLength(0);
		expect(s.histories).toHaveLength(0);
	});

	it("the same rollback on the test balances", async () => {
		s.failHistorySaveAt = 2;
		const r = await buy({ userDomain: "test" });
		expect(r.status).toBe(500);
		expect(s.wallet).toMatchObject({
			test_available: 3_000,
			test_commission: 5,
			available: 10_000,
		});
		expect(s.transactions).toHaveLength(0);
	});
});

describe("two purchases at the same moment cannot both spend the same money", () => {
	it("with 1,500 in the wallet, exactly one of two 1,000 purchases goes through", async () => {
		s.wallet.available = 1_500;
		const [a, b] = await Promise.all([buy(), buy()]);
		expect([a.status, b.status].sort()).toEqual([200, 400]);
		expect(s.wallet.available).toBe(500);
		expect(s.transactions).toHaveLength(1);
	});
});
