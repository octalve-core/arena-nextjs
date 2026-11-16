import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	BODY_LIMITS,
	PayloadTooLargeError,
	buildRequest,
	cleanupUploads,
} from "@/server/http/request";

const make = (init: RequestInit & { path?: string } = {}) =>
	new Request(`http://localhost${init.path ?? "/api/v1/user/login"}`, init);

afterEach(() => vi.unstubAllEnvs());

describe("client IP (rate-limit key)", () => {
	it("prefers platform headers the client cannot forge", async () => {
		const req = await buildRequest(
			make({
				headers: {
					"cf-connecting-ip": "198.51.100.7",
					"x-forwarded-for": "6.6.6.6, 10.0.0.1",
				},
			}),
			"/api/v1/user",
			"/login"
		);
		expect(req.ip).toBe("198.51.100.7");
	});

	it("ignores a spoofed left-most X-Forwarded-For entry (1 trusted hop)", async () => {
		const req = await buildRequest(
			make({ headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.5" } }),
			"/api/v1/user",
			"/login"
		);
		expect(req.ip).toBe("203.0.113.5");
	});

	it("honours TRUSTED_PROXY_HOPS for deployments behind two proxies", async () => {
		vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
		const req = await buildRequest(
			make({
				headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.5, 10.0.0.1" },
			}),
			"/api/v1/user",
			"/login"
		);
		expect(req.ip).toBe("203.0.113.5");
	});
});

describe("body limits", () => {
	it("rejects an oversized declared body before reading it", async () => {
		const request = make({
			method: "POST",
			headers: {
				"content-type": "application/json",
				"content-length": String(BODY_LIMITS.text + 1),
			},
			body: "{}",
		});
		await expect(
			buildRequest(request, "/api/v1/user", "/login")
		).rejects.toBeInstanceOf(PayloadTooLargeError);
	});

	it("rejects an oversized body even without a content-length header", async () => {
		const big = JSON.stringify({ blob: "x".repeat(BODY_LIMITS.text + 10) });
		const request = make({
			method: "POST",
			headers: { "content-type": "application/json" },
			body: big,
		});
		await expect(
			buildRequest(request, "/api/v1/user", "/login")
		).rejects.toBeInstanceOf(PayloadTooLargeError);
	});

	it("treats malformed JSON as an empty body (handlers then fail validation)", async () => {
		const request = make({
			method: "POST",
			headers: { "content-type": "application/json" },
			body: "{not json",
		});
		const req = await buildRequest(request, "/api/v1/user", "/login");
		expect(req.body).toEqual({});
	});
});

describe("multipart uploads", () => {
	it("exposes files like express-fileupload and cleans temp files up", async () => {
		const form = new FormData();
		form.append("note", "hello");
		form.append(
			"file",
			new File([new Uint8Array([1, 2, 3])], "pic.png", { type: "image/png" })
		);
		const req = await buildRequest(
			make({ method: "POST", path: "/api/v1/file", body: form }),
			"/api/v1/file",
			"/"
		);

		expect(req.body).toEqual({ note: "hello" });
		const file = req.files!.file as any;
		expect(file).toMatchObject({
			name: "pic.png",
			mimetype: "image/png",
			size: 3,
		});
		expect(fs.existsSync(file.tempFilePath)).toBe(true);

		await cleanupUploads(req.files);
		expect(fs.existsSync(file.tempFilePath)).toBe(false);
		// idempotent: handlers may already have removed it
		await expect(cleanupUploads(req.files)).resolves.toBeUndefined();
	});
});

describe("raw body (ISS-0015: webhook signatures are over the bytes the provider sent)", () => {
	it("keeps a JSON body's text exactly as received, next to the parsed body", async () => {
		const raw = '{ "event":  "charge.success",\n  "data": { "b": 2, "a": 1 } }';
		const req = await buildRequest(
			make({
				method: "POST",
				headers: { "content-type": "application/json" },
				body: raw,
			}),
			"/api/v1/wallet",
			"/manage-webhook"
		);
		expect(req.rawBody).toBe(raw);
		expect(req.body).toEqual({ event: "charge.success", data: { b: 2, a: 1 } });
		expect(JSON.stringify(req.body)).not.toBe(raw); // exactly why re-serialising cannot be trusted
	});

	it("has no raw body for GETs or non-JSON bodies", async () => {
		const get = await buildRequest(make(), "/api/v1/user", "/x");
		expect(get.rawBody).toBeUndefined();
		const form = await buildRequest(
			make({
				method: "POST",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				body: "a=1",
			}),
			"/api/v1/user",
			"/x"
		);
		expect(form.rawBody).toBeUndefined();
		expect(form.body).toEqual({ a: "1" });
	});
});
