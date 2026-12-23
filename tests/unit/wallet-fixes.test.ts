import { beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";
import { referralSystem } from "@/server/modules/electricity/electricity.controller";

// Controller-level tests for ISS-0001 (transferFund pin), ISS-0002 (Paystack webhook payload) and ISS-0022
// (Paystack webhook lookups / idempotency). The repositories are in-memory fakes: no database.
const db = vi.hoisted(() => ({
	pendingByReference: vi.fn(),
	pendingByTransfer: vi.fn(),
	pendingUpdate: vi.fn(),
	pendingSettle: vi.fn(),
	pendingSaves: [] as any[],
	walletByUser: vi.fn(),
	walletCredit: vi.fn(),
	histories: [] as any[],
	userByEmail: vi.fn(),
	notifications: [] as any[],
	usecase: [] as any[],
	historyDelete: vi.fn(),
	axiosGet: vi.fn(),
}));

const saved = (sink: any[]) => async (data: any) => {
	const record = { _id: `id-${sink.length + 1}`, ...data };
	sink.push(record);
	return record;
};

// the wrong-PIN count is kept in PostgreSQL: here it is kept in memory
vi.mock("@/server/repositories/rate-limit.repository", async () => ({
	rateLimitRepository: (
		await import("@/server/lib/secret-gate")
	).memoryCounters(),
}));
vi.mock("@/server/repositories/pending-history.repository", () => ({
	isDuplicateFundingKey: () => false,
	pendingHistoryRepository: {
		create: saved(db.pendingSaves),
		findByEitherReference: db.pendingByReference,
		findByTransferCode: db.pendingByTransfer,
		update: db.pendingUpdate,
		settleUnlessSuccess: db.pendingSettle,
	},
}));
vi.mock("@/server/repositories/wallet-history.repository", () => ({
	walletHistoryRepository: {
		create: saved(db.histories),
		remove: db.historyDelete,
		nextSerial: async () => "SN-1",
	},
}));
vi.mock("axios", () => ({ default: { get: db.axiosGet } }));
vi.mock("@/server/repositories/notification.repository", () => ({
	notificationRepository: { create: saved(db.notifications) },
}));
vi.mock("@/server/repositories/wallet.repository", async importOriginal => ({
	...(await importOriginal<object>()),
	walletRepository: { findByUser: db.walletByUser, credit: db.walletCredit },
}));
vi.mock("@/server/repositories/user.repository", () => ({
	userRepository: { findByEmail: db.userByEmail },
}));
vi.mock("@/server/repositories/config.repository", () => ({
	configRepository: {
		useCase: async () => db.usecase?.[0],
		useCases: async () => db.usecase,
	},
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
	db.walletCredit.mockResolvedValue({ available: 6000 });
	db.pendingSettle.mockImplementation(async () => ({ statusText: "pending" }));
	db.usecase = [
		{ transferFund: "enable", cardFundingMini: 0, cardFundingMax: 1e9 },
	];
});

describe("ISS-0001: transferFund checks the wallet PIN instead of crashing", () => {
	const hash = bcrypt.hashSync("1234", 4);
	const sender = (extra = {}) => ({ wallet_pin: hash, available: 0, ...extra });
	const setup = (senderWallet: any) => {
		db.userByEmail.mockResolvedValue({ _id: "u2" });
		db.walletByUser.mockImplementation(async (userId: any) =>
			userId === "u1" ? senderWallet : { available: 10 }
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
		currency: "NGN",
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
		// as the app ships: fundings go straight into the wallet (the webhook follows this setting, ISS-0066)
		db.usecase = [{ autoFund: "enable", cardFundingMax: 1e9 }];
		db.userByEmail.mockResolvedValue({ _id: "u1" });
		db.walletByUser.mockResolvedValue(wallet);
	});

	it("rejects a bad signature", async () => {
		const r = await hook({
			...event("charge.success", charge),
			headers: { "x-paystack-signature": "nope" },
		});
		expect(r.status).toBe(400);
		expect(db.histories).toHaveLength(0);
	});

	// the repository matches both record shapes (the webhook's `data.reference`, the client verify's
	// `data.data.reference`): tests/contracts/pending-history-repository.contract.ts
	it("looks the payment up by TRANSACTION reference, never by the card's authorization code", async () => {
		db.pendingByReference.mockResolvedValue(null);
		await hook(event("charge.success", charge));
		expect(db.pendingByReference).toHaveBeenCalledTimes(1);
		expect(db.pendingByReference).toHaveBeenCalledWith("ref-1");
	});

	it("credits a payment nobody has seen yet, exactly once, storing the event as the history data", async () => {
		db.pendingByReference.mockResolvedValue(null);
		const r = await hook(event("charge.success", charge));
		expect(r.status).toBe(200);
		expect(db.histories).toHaveLength(1);
		expect(db.histories[0]).toMatchObject({
			type: "credit",
			amount: 5000,
			data: charge,
		});
		expect(db.walletCredit).toHaveBeenCalledWith("u1", "live", 5000);
	});

	it("a replayed event for a payment already recorded as successful credits nothing (webhooks are retried)", async () => {
		db.pendingByReference.mockResolvedValue({
			_id: "p1",
			user: "u1",
			statusText: "success",
			amount: 5000,
		});
		const r = await hook(event("charge.success", charge));
		expect(r.status).toBe(200);
		expect(db.histories).toHaveLength(0);
		expect(db.walletCredit).not.toHaveBeenCalled();
	});

	it("a pending payment is completed by the webhook: no ReferenceError, event stored as the history data", async () => {
		db.pendingByReference.mockResolvedValue({
			_id: "p1",
			user: "u1",
			statusText: "pending",
			amount: 5000,
		});
		const r = await hook(event("charge.success", charge));
		expect(r.status).toBe(200);
		// settled with a conditional update (only while not yet a success), so a second delivery credits nothing
		expect(db.pendingSettle).toHaveBeenCalledWith(
			"p1",
			expect.objectContaining({ status: true, statusText: "success" })
		);
		expect(db.histories).toHaveLength(1);
		expect(db.histories[0].data).toEqual(charge);
		expect(db.walletCredit).toHaveBeenCalledWith("u1", "live", 5000);
	});

	it("an event without a reference never matches an arbitrary record", async () => {
		db.pendingByReference.mockResolvedValue({
			_id: "other",
			statusText: "success",
		});
		const { reference, ...noRef } = charge;
		void reference;
		await hook(event("charge.success", noRef));
		expect(db.pendingByReference).not.toHaveBeenCalled();
	});

	it("transfer events are matched by `data.transfer_code` (the key used to contain `?.`)", async () => {
		db.pendingByTransfer.mockResolvedValue({
			_id: "p9",
			user: "u1",
			statusText: "pending",
			amount: 100,
		});
		await hook(
			event("transfer.success", { transfer_code: "TRF_1", reason: "r" })
		);
		expect(db.pendingByTransfer).toHaveBeenCalledWith("TRF_1");
		expect(db.pendingUpdate).toHaveBeenCalledWith(
			"p9",
			expect.objectContaining({ statusText: "success" })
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
				currency: "NGN",
				customer: { email: "ada@x.test" },
			},
		},
	};
	const fund = async (autoFund: "enable" | "disable") => {
		db.usecase = [
			{ fundWallet: "enable", fundWalletPaystack: "enable", autoFund },
		];
		db.axiosGet.mockResolvedValue(verified);
		db.walletByUser.mockResolvedValue({ available: 1000 });
		const { fundWallet } =
			await import("@/server/modules/wallet/wallet.controller");
		return run(fundWallet, {
			body: { reference: "ref-9" },
			user: { _id: "u1", email: "ada@x.test" },
			userDomain: "live",
		});
	};

	// ISS-0041: the credit, the history and the record are one unit of work (the database undoes a half-written funding:
	// tests/integration/in-app-funding.test.ts), and a referral bonus is paid afterwards, so its failure no longer
	// takes the funding back (it used to, and answered 500 for a payment that had been verified).
	it("auto-funded: a referral bonus that fails does not undo the funding", async () => {
		vi.mocked(referralSystem).mockRejectedValueOnce(new Error("boom"));
		const r = await fund("enable");
		expect(r.status).toBe(200);
		expect(db.histories).toHaveLength(1);
		expect(db.historyDelete).not.toHaveBeenCalled();
		expect(db.walletCredit.mock.calls).toEqual([["u1", "live", 5000]]); // credited once, never taken back
	});

	it("pending flow (autoFund off): nothing is credited and the balance is never touched", async () => {
		vi.mocked(referralSystem).mockRejectedValueOnce(new Error("boom"));
		const r = await fund("disable");
		expect(r.status).toBe(200);
		expect(db.histories).toHaveLength(1);
		expect(db.walletCredit).not.toHaveBeenCalled();
	});

	it("happy path: credited once, nothing rolled back", async () => {
		const r = await fund("enable");
		expect(r.status).toBe(200);
		expect(db.walletCredit.mock.calls).toEqual([["u1", "live", 5000]]);
		expect(db.historyDelete).not.toHaveBeenCalled();
	});
});
