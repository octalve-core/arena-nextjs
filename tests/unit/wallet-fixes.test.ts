import { beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";
import { referralSystem } from "@/server/modules/electricity/electricity.controller";

// Controller-level tests for ISS-0001 (transferFund pin), ISS-0002 (Paystack webhook payload) and ISS-0022
// (Paystack webhook lookups / idempotency). The models are in-memory fakes: no database.
const db = vi.hoisted(() => ({
	pendingFindOne: vi.fn(),
	pendingUpdate: vi.fn(),
	pendingSettle: vi.fn(),
	pendingSaves: [] as any[],
	walletFindOne: vi.fn(),
	walletUpdate: vi.fn(),
	histories: [] as any[],
	userFindOne: vi.fn(),
	userFindById: vi.fn(),
	notifications: [] as any[],
	usecase: [] as any[],
	historyDelete: vi.fn(),
	axiosGet: vi.fn(),
}));

const doc = (sink: any[]) =>
	class {
		_id = "id-1";
		constructor(d: any) {
			Object.assign(this, d);
		}
		save() {
			sink.push({ ...this });
			return Promise.resolve(this);
		}
	};

vi.mock("@/server/models/pending-history.model", () => ({
	default: Object.assign(doc(db.pendingSaves), {
		findOne: db.pendingFindOne,
		findByIdAndUpdate: db.pendingUpdate,
		findOneAndUpdate: db.pendingSettle,
	}),
}));
vi.mock("@/server/models/wallet-history.model", () => ({
	default: Object.assign(doc(db.histories), {
		findByIdAndDelete: db.historyDelete,
		find: async () => [],
	}),
}));
vi.mock("axios", () => ({ default: { get: db.axiosGet } }));
vi.mock("@/server/models/notification.model", () => ({
	default: doc(db.notifications),
}));
vi.mock("@/server/models/wallet.model", () => ({
	default: { findOne: db.walletFindOne, findOneAndUpdate: db.walletUpdate },
}));
vi.mock("@/server/models/user.model", () => ({
	default: { findOne: db.userFindOne, findById: db.userFindById },
}));
vi.mock("@/server/models/use-case.model", () => ({
	default: { find: () => Promise.resolve(db.usecase) },
}));
vi.mock("@/server/modules/data/data.controller", () => ({
	getSerialNo: async () => "SN-1",
}));
vi.mock("@/server/modules/electricity/electricity.controller", () => ({
	referralSystem: vi.fn(),
}));

const KEY = "sk_test_unit_key";
process.env.PAYSTACK_KEY = KEY;

const run = async (
	handler: (req: ApiRequest, res: ApiResponse) => Promise<unknown>,
	req: Partial<ApiRequest>
) => {
	const res = new ApiResponse();
	await handler(req as ApiRequest, res);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};

beforeEach(() => {
	vi.clearAllMocks();
	db.pendingSaves.length = 0;
	db.histories.length = 0;
	db.notifications.length = 0;
	// the wallet after a credit, as the database would answer
	db.walletUpdate.mockResolvedValue({ available: 6000 });
	db.pendingSettle.mockImplementation(async () => ({ statusText: "pending" }));
	db.usecase = [
		{ transferFund: "enable", cardFundingMini: 0, cardFundingMax: 1e9 },
	];
});

describe("ISS-0001: transferFund checks the wallet PIN instead of crashing", () => {
	const hash = bcrypt.hashSync("1234", 4);
	const sender = (extra = {}) => ({ wallet_pin: hash, available: 0, ...extra });
	const setup = (senderWallet: any) => {
		db.userFindOne.mockResolvedValue({ _id: "u2" });
		db.walletFindOne.mockImplementation(async (q: any) =>
			q?.user === "u1" ? senderWallet : { available: 10 }
		);
	};
	const call = async (body: object, extra: Partial<ApiRequest> = {}) => {
		const { transferFund } =
			await import("@/server/modules/wallet/wallet.controller");
		return run(transferFund, {
			body: { amount: 100, user: "b@x.test", type: "email", ...body },
			user: { _id: "u1" },
			userAuth: "web",
			userDomain: "live",
			...extra,
		});
	};

	it("asks for the PIN (400) when the wallet has one and none was sent", async () => {
		setup(sender());
		const r = await call({});
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			msg: "Wallet transaction pin required",
			param: "wallet_pin",
		});
	});

	it("rejects a wrong PIN (400)", async () => {
		setup(sender());
		const r = await call({ pin: "9999" });
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({ msg: "Invalid wallet pin" });
	});

	it("accepts the right PIN: it gets as far as the balance check (not a 500)", async () => {
		setup(sender());
		const r = await call({ pin: "1234" });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Insuffient wallet balance");
	});

	it("a wallet with no PIN needs none, and the API channel never needs one", async () => {
		setup(sender({ wallet_pin: undefined }));
		expect((await call({})).body.error[0].msg).toBe(
			"Insuffient wallet balance"
		);
		setup(sender());
		expect((await call({}, { userAuth: "api" })).body.error[0].msg).toBe(
			"Insuffient wallet balance"
		);
	});
});

describe("Paystack webhook (ISS-0002, ISS-0022)", () => {
	const event = (name: string, data: object) => {
		const body = { event: name, data };
		const sig = crypto
			.createHmac("sha512", KEY)
			.update(JSON.stringify(body))
			.digest("hex");
		return {
			body,
			headers: { "x-paystack-signature": sig },
		} as unknown as Partial<ApiRequest>;
	};
	const charge = {
		reference: "ref-1",
		amount: 500_000,
		gateway_response: "Approved",
		customer: { email: "ada@x.test" },
		authorization: { authorization_code: "AUTH_shared_by_one_card" },
	};
	const hook = async (req: Partial<ApiRequest>) => {
		const { WebhookLinkPaystack } =
			await import("@/server/modules/wallet/wallet.controller");
		return run(WebhookLinkPaystack, req);
	};
	const wallet = { available: 1000 };
	beforeEach(() => {
		db.userFindOne.mockResolvedValue({ _id: "u1" });
		db.walletFindOne.mockResolvedValue(wallet);
	});

	it("rejects a bad signature", async () => {
		const r = await hook({
			...event("charge.success", charge),
			headers: { "x-paystack-signature": "nope" },
		});
		expect(r.status).toBe(400);
		expect(db.histories).toHaveLength(0);
	});

	it("looks the payment up by TRANSACTION reference (both record shapes), never by the card's authorization code", async () => {
		db.pendingFindOne.mockResolvedValue(null);
		await hook(event("charge.success", charge));
		expect(db.pendingFindOne).toHaveBeenCalledTimes(1);
		const query = JSON.stringify(db.pendingFindOne.mock.calls[0][0]);
		expect(query).toContain('"data.reference":"ref-1"');
		expect(query).toContain('"data.data.reference":"ref-1"');
		expect(query).not.toContain("authorization");
		expect(query).not.toContain("?.");
	});

	it("credits a payment nobody has seen yet, exactly once, storing the event as the history data", async () => {
		db.pendingFindOne.mockResolvedValue(null);
		const r = await hook(event("charge.success", charge));
		expect(r.status).toBe(200);
		expect(db.histories).toHaveLength(1);
		expect(db.histories[0]).toMatchObject({
			type: "credit",
			amount: 5000,
			data: charge,
		});
		expect(db.walletUpdate).toHaveBeenCalledWith(
			{ user: "u1" },
			{ $inc: { available: 5000 } },
			{ new: true }
		);
	});

	it("a replayed event for a payment already recorded as successful credits nothing (webhooks are retried)", async () => {
		db.pendingFindOne.mockResolvedValue({
			_id: "p1",
			user: "u1",
			statusText: "success",
			amount: 5000,
		});
		const r = await hook(event("charge.success", charge));
		expect(r.status).toBe(200);
		expect(db.histories).toHaveLength(0);
		expect(db.walletUpdate).not.toHaveBeenCalled();
	});

	it("a pending payment is completed by the webhook: no ReferenceError, event stored as the history data", async () => {
		db.pendingFindOne.mockResolvedValue({
			_id: "p1",
			user: "u1",
			statusText: "pending",
			amount: 5000,
		});
		const r = await hook(event("charge.success", charge));
		expect(r.status).toBe(200);
		// settled with a conditional update (only while not yet a success), so a second delivery credits nothing
		expect(db.pendingSettle).toHaveBeenCalledWith(
			{ _id: "p1", statusText: { $not: /^success$/i } },
			expect.objectContaining({ status: true, statusText: "success" }),
			{ new: false }
		);
		expect(db.histories).toHaveLength(1);
		expect(db.histories[0].data).toEqual(charge);
		expect(db.walletUpdate).toHaveBeenCalledWith(
			{ user: "u1" },
			{ $inc: { available: 5000 } },
			{ new: true }
		);
	});

	it("an event without a reference never matches an arbitrary record", async () => {
		db.pendingFindOne.mockResolvedValue({
			_id: "other",
			statusText: "success",
		});
		const { reference, ...noRef } = charge;
		void reference;
		await hook(event("charge.success", noRef));
		expect(db.pendingFindOne).not.toHaveBeenCalled();
	});

	it("transfer events are matched by `data.transfer_code` (the key used to contain `?.`)", async () => {
		db.pendingFindOne.mockResolvedValue({
			_id: "p9",
			user: "u1",
			statusText: "pending",
			amount: 100,
		});
		await hook(
			event("transfer.success", { transfer_code: "TRF_1", reason: "r" })
		);
		// the query (the repository adds the unit-of-work options after it)
		expect(db.pendingFindOne.mock.calls[0][0]).toEqual({
			"data.transfer_code": "TRF_1",
		});
		expect(db.pendingUpdate).toHaveBeenCalledWith(
			"p9",
			expect.objectContaining({ statusText: "success" }),
			{ new: true }
		);
	});
});

describe("ISS-0008, ISS-0041: a card funding is credited once and never half-recorded", () => {
	const verified = {
		data: {
			status: true,
			data: {
				status: "success",
				amount: 500_000,
				fees: 0,
				gateway_response: "Approved",
				reference: "ref-9",
			},
		},
	};
	const fund = async (autoFund: "enable" | "disable") => {
		db.usecase = [
			{ fundWallet: "enable", fundWalletPaystack: "enable", autoFund },
		];
		db.axiosGet.mockResolvedValue(verified);
		db.walletFindOne.mockResolvedValue({ available: 1000 });
		const { fundWallet } =
			await import("@/server/modules/wallet/wallet.controller");
		return run(fundWallet, {
			body: { reference: "ref-9" },
			user: { _id: "u1" },
			userDomain: "live",
		});
	};

	// ISS-0041: the credit, the history and the record are one unit of work (MongoDB undoes a half-written funding:
	// tests/integration/in-app-funding.test.ts), and a referral bonus is paid afterwards, so its failure no longer
	// takes the funding back (it used to, and answered 500 for a payment that had been verified).
	it("auto-funded: a referral bonus that fails does not undo the funding", async () => {
		vi.mocked(referralSystem).mockRejectedValueOnce(new Error("boom"));
		const r = await fund("enable");
		expect(r.status).toBe(200);
		expect(db.histories).toHaveLength(1);
		expect(db.historyDelete).not.toHaveBeenCalled();
		expect(db.walletUpdate.mock.calls).toEqual([
			[{ user: "u1" }, { $inc: { available: 5000 } }, { new: true }], // credited once, never taken back
		]);
	});

	it("pending flow (autoFund off): nothing is credited and the balance is never touched", async () => {
		vi.mocked(referralSystem).mockRejectedValueOnce(new Error("boom"));
		const r = await fund("disable");
		expect(r.status).toBe(200);
		expect(db.histories).toHaveLength(1);
		expect(db.walletUpdate).not.toHaveBeenCalled();
	});

	it("happy path: credited once, nothing rolled back", async () => {
		const r = await fund("enable");
		expect(r.status).toBe(200);
		expect(db.walletUpdate.mock.calls).toEqual([
			[{ user: "u1" }, { $inc: { available: 5000 } }, { new: true }],
		]);
		expect(db.historyDelete).not.toHaveBeenCalled();
	});
});
