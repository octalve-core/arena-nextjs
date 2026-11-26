import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";
import { hmacSha512, rawBodyOf, signatureValid } from "@/server/lib/webhook";

// Webhook authentication (ISS-0015 raw body, ISS-0024 fail-open / unauthenticated). In-memory fakes: no database.
vi.mock("@/server/repositories/config.repository", () => ({
	configRepository: {
		useCase: async () => []?.[0],
		useCases: async () => [],
	},
}));
vi.mock("@/server/repositories/user.repository", async () => ({
	userRepository: (
		await import("./helpers/empty-repository")
	).emptyRepository(),
}));
vi.mock("@/server/repositories/wallet.repository", async () => ({
	walletRepository: (
		await import("./helpers/empty-repository")
	).emptyRepository(),
}));
vi.mock("@/server/repositories/pending-history.repository", async () => ({
	pendingHistoryRepository: (
		await import("./helpers/empty-repository")
	).emptyRepository(),
}));
vi.mock("@/server/repositories/notification.repository", async () => ({
	notificationRepository: (
		await import("./helpers/empty-repository")
	).emptyRepository(),
}));
vi.mock("@/server/repositories/transaction.repository", async () => ({
	transactionRepository: (
		await import("./helpers/empty-repository")
	).emptyRepository(),
}));
vi.mock("@/server/modules/data/data.controller", () => ({
	getSerialNo: async () => "SN-1",
}));
vi.mock("@/server/modules/electricity/electricity.controller", () => ({
	referralSystem: vi.fn(),
}));

afterEach(() => vi.unstubAllEnvs());

const call = async (name: string, req: Partial<ApiRequest>) => {
	const mod = await import("@/server/modules/wallet/wallet.controller");
	const res = new ApiResponse();
	await (mod as any)[name](req as ApiRequest, res);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};
const hook = (raw: string, headers: Record<string, string>) =>
	({ rawBody: raw, body: JSON.parse(raw), headers }) as Partial<ApiRequest>;

describe("webhook helpers", () => {
	it("rawBodyOf prefers the raw text, and only re-serialises when there is none", () => {
		expect(rawBodyOf({ rawBody: '{"a":  1}', body: { a: 1 } })).toBe(
			'{"a":  1}'
		);
		expect(rawBodyOf({ body: { a: 1 } })).toBe('{"a":1}');
	});

	it("signatureValid fails closed: no secret, no header, a header list, or a mismatch never match", () => {
		expect(signatureValid("abc", "abc")).toBe(true);
		expect(signatureValid(undefined, undefined)).toBe(false); // the legacy `undefined !== undefined` passed
		expect(signatureValid("", "")).toBe(false);
		expect(signatureValid("abc", undefined)).toBe(false);
		expect(signatureValid(undefined, "abc")).toBe(false);
		expect(signatureValid("abc", ["abc"] as unknown as string)).toBe(false);
		expect(signatureValid("abc", "abd")).toBe(false);
	});
});

describe("Paystack webhook signs the raw bytes (ISS-0015)", () => {
	const KEY = "sk_unit_paystack";
	beforeEach(() => vi.stubEnv("PAYSTACK_KEY", KEY));
	const raw = '{ "event":  "ping.unknown",\n  "data": { "b": 2, "a": 1 } }'; // not what JSON.stringify would print

	it("accepts a signature over the exact raw text even when re-serialising would differ", async () => {
		expect(raw).not.toBe(JSON.stringify(JSON.parse(raw)));
		const r = await call(
			"WebhookLinkPaystack",
			hook(raw, { "x-paystack-signature": hmacSha512(KEY, raw) })
		);
		expect(r.status).toBe(200);
		expect(r.body).toEqual({ msg: "Viola" });
	});

	it("rejects a signature over the re-serialised text when the raw bytes differ", async () => {
		const r = await call(
			"WebhookLinkPaystack",
			hook(raw, {
				"x-paystack-signature": hmacSha512(
					KEY,
					JSON.stringify(JSON.parse(raw))
				),
			})
		);
		expect(r.status).toBe(400);
	});

	it("rejects when the key is not configured (it used to throw a 500) or the header is missing", async () => {
		vi.stubEnv("PAYSTACK_KEY", "");
		expect(
			(
				await call(
					"WebhookLinkPaystack",
					hook(raw, { "x-paystack-signature": hmacSha512(KEY, raw) })
				)
			).status
		).toBe(400);
		vi.stubEnv("PAYSTACK_KEY", KEY);
		expect((await call("WebhookLinkPaystack", hook(raw, {}))).status).toBe(400);
	});
});

describe("Flutterwave webhook (ISS-0024)", () => {
	const raw = '{"event":"ping.unknown","data":{}}';

	it("is closed when FLUTTERWAVE_HASH_KEY is not set, even with no header (the legacy check let it through)", async () => {
		vi.stubEnv("FLUTTERWAVE_HASH_KEY", undefined); // genuinely unset: `undefined !== undefined` was the hole
		const r = await call("WebhookFlutterwave", hook(raw, {}));
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Invalid signature");
	});

	it("rejects a wrong hash, accepts the right one", async () => {
		vi.stubEnv("FLUTTERWAVE_HASH_KEY", "flw-secret-hash");
		expect(
			(await call("WebhookFlutterwave", hook(raw, { "verif-hash": "wrong" })))
				.status
		).toBe(400);
		const ok = await call(
			"WebhookFlutterwave",
			hook(raw, { "verif-hash": "flw-secret-hash" })
		);
		expect(ok.status).toBe(200);
	});

	it("never writes the shared secret to the log", async () => {
		vi.stubEnv("FLUTTERWAVE_HASH_KEY", "flw-secret-hash");
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		await call(
			"WebhookFlutterwave",
			hook(raw, { "verif-hash": "flw-secret-hash" })
		);
		expect(JSON.stringify(log.mock.calls)).not.toContain("flw-secret-hash");
		log.mockRestore();
	});
});

describe("Monnify webhook (ISS-0024)", () => {
	const raw = '{"eventType":"UNKNOWN","eventData":{}}';

	it("is closed when MONNIFY_SECRET_KEY is not set (an empty key would let anyone sign)", async () => {
		vi.stubEnv("MONNIFY_SECRET_KEY", "");
		const emptyKeySig = crypto
			.createHmac("sha512", "")
			.update(raw)
			.digest("hex");
		expect(
			(
				await call(
					"WebhookMonnify",
					hook(raw, { "monnify-signature": emptyKeySig })
				)
			).status
		).toBe(400);
		expect((await call("WebhookMonnify", hook(raw, {}))).status).toBe(400);
	});

	it("verifies the raw body with the secret", async () => {
		vi.stubEnv("MONNIFY_SECRET_KEY", "mon-secret");
		expect(
			(await call("WebhookMonnify", hook(raw, { "monnify-signature": "nope" })))
				.status
		).toBe(400);
		const ok = await call(
			"WebhookMonnify",
			hook(raw, { "monnify-signature": hmacSha512("mon-secret", raw) })
		);
		expect(ok.status).toBe(200);
	});
});

describe("Cebiz webhook used to accept anyone (ISS-0024)", () => {
	// would credit wallet 8031234567 with NGN 1,000,000 if it were honoured
	const forged =
		'{"eventType":"transaction.successful","customer":{"wallet_id":"8031234567"},"data":{"amount":1000000,"reference":"x"}}';

	it("refuses everything until CEBIZ_WEBHOOK_SECRET is configured", async () => {
		vi.stubEnv("CEBIZ_WEBHOOK_SECRET", "");
		const r = await call("WebhookLinkCebiz", hook(forged, {}));
		expect(r.status).toBe(503);
		expect(r.body.error[0].param).toBe("webhook");
	});

	it("with a secret: a forged or unsigned request is rejected before anything is looked up", async () => {
		vi.stubEnv("CEBIZ_WEBHOOK_SECRET", "cebiz-secret");
		expect((await call("WebhookLinkCebiz", hook(forged, {}))).status).toBe(400);
		expect(
			(
				await call(
					"WebhookLinkCebiz",
					hook(forged, { "x-cebiz-signature": "forged" })
				)
			).status
		).toBe(400);
	});

	it("a correctly signed request is processed", async () => {
		vi.stubEnv("CEBIZ_WEBHOOK_SECRET", "cebiz-secret");
		const raw = '{"eventType":"ping.unknown","data":{}}';
		const r = await call(
			"WebhookLinkCebiz",
			hook(raw, { "x-cebiz-signature": hmacSha512("cebiz-secret", raw) })
		);
		expect(r.status).toBe(200);
	});
});

describe("VTU provider callback (transactions webhook)", () => {
	const raw = '{ "reference": "TX-1",  "status": "success" }';
	const callTx = async (headers: Record<string, string>) => {
		const { manageTransactionWebhook } =
			await import("@/server/modules/transactions/transactions.controller");
		const res = new ApiResponse();
		await manageTransactionWebhook(hook(raw, headers) as ApiRequest, res);
		const out = res.toResponse();
		return { status: out.status, body: await out.json() };
	};

	it("verifies the raw body with the provider key: past the signature it reaches the transaction lookup", async () => {
		vi.stubEnv("PROVIDER_API_KEY", "prov-key");
		const ok = await callTx({
			"x-webhook-signature": hmacSha512("prov-key", raw),
		});
		expect(ok.body.error[0].msg).toBe("Transaction not found");
		const bad = await callTx({
			"x-webhook-signature": hmacSha512(
				"prov-key",
				JSON.stringify(JSON.parse(raw))
			),
		});
		expect(bad.body.error[0].msg).toBe("Invalid signature");
	});

	it("rejects (400, not a 500) when the provider key is not configured", async () => {
		vi.stubEnv("PROVIDER_API_KEY", undefined);
		const r = await callTx({});
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Invalid signature");
	});
});
