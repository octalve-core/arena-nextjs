import { describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import { ApiResponse } from "@/server/http/response";
import { rateLimit } from "@/server/middleware/rate-limiter";
import { rateLimitKey } from "@/server/lib/rate-limit-key";

vi.stubEnv("ACCESS_TOKEN_SECRET", "test-secret-0123456789");

const tokenFor = (id: string, secret = "test-secret-0123456789") =>
	jwt.sign({ id }, secret);
const request = (ip: string, token?: string) => ({
	ip,
	header: (name: string) =>
		name.toLowerCase() === "authorization" ? token : undefined,
});
/** one call through a limiter: the status it answered, or 200 when it let the request through */
const hit = (limiter: any, req: any) => {
	const res = new ApiResponse();
	let passed = false;
	limiter(req, res, () => {
		passed = true;
	});
	return passed ? 200 : res.statusCode;
};

describe("what a request counts against", () => {
	it("a signed-in person counts as themselves, wherever they are", () => {
		const t = tokenFor("u1");
		expect(rateLimitKey(request("1.1.1.1", t) as any)).toBe("user:u1");
		expect(rateLimitKey(request("2.2.2.2", t) as any)).toBe("user:u1");
	});
	it("a visitor, an API key and a token that does not check out count by address", () => {
		expect(rateLimitKey(request("1.1.1.1") as any)).toBe("ip:1.1.1.1");
		expect(rateLimitKey(request("1.1.1.1", "Bearer sk_live_abc") as any)).toBe(
			"ip:1.1.1.1"
		);
		expect(
			rateLimitKey(request("1.1.1.1", tokenFor("u1", "another-secret")) as any)
		).toBe("ip:1.1.1.1");
		expect(rateLimitKey(request("1.1.1.1", "a.b.c") as any)).toBe("ip:1.1.1.1");
	});
});

describe("the rate limit", () => {
	const limiter = () => rateLimit({ windowMs: 60_000, max: 3 });

	it("people sharing one address do not use up each other's calls", () => {
		const l = limiter();
		const ada = request("9.9.9.9", tokenFor("ada"));
		const tunde = request("9.9.9.9", tokenFor("tunde"));
		for (let i = 0; i < 3; i++) expect(hit(l, ada)).toBe(200);
		expect(hit(l, ada)).toBe(429); // Ada is over her own limit
		for (let i = 0; i < 3; i++) expect(hit(l, tunde)).toBe(200); // Tunde is not
		expect(hit(l, tunde)).toBe(429);
	});

	it("visitors at one address share their limit, so guessing a code stays limited", () => {
		const l = limiter();
		for (let i = 0; i < 3; i++) expect(hit(l, request("5.5.5.5"))).toBe(200);
		expect(hit(l, request("5.5.5.5"))).toBe(429);
		expect(hit(l, request("6.6.6.6"))).toBe(200);
	});

	it("making up tokens does not get a caller out of the address's limit", () => {
		const l = limiter();
		for (let i = 0; i < 3; i++)
			expect(hit(l, request("7.7.7.7", `x${i}.y.z`))).toBe(200);
		expect(hit(l, request("7.7.7.7", "another.made.up"))).toBe(429);
		expect(
			hit(l, request("7.7.7.7", tokenFor("forged", "another-secret")))
		).toBe(429);
	});

	it("one person on two devices shares one limit", () => {
		const l = limiter();
		const t = tokenFor("ada");
		hit(l, request("1.1.1.1", t));
		hit(l, request("2.2.2.2", t));
		hit(l, request("3.3.3.3", t));
		expect(hit(l, request("4.4.4.4", t))).toBe(429);
	});

	it("tells the caller how long to wait", () => {
		const l = limiter();
		const req = request("8.8.8.8");
		for (let i = 0; i < 3; i++) hit(l, req);
		const res = new ApiResponse();
		l(req as any, res, () => {});
		expect(res.statusCode).toBe(429);
		expect(res.headers.get("Retry-After")).toBeTruthy();
		expect(res.headers.get("RateLimit-Limit")).toBe("3");
		expect(res.headers.get("RateLimit-Remaining")).toBe("0");
	});
});
