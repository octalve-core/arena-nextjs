import { beforeAll, describe, expect, it, vi } from "vitest";

// No database in unit tests: the dispatcher only connects after rate limiting.
vi.mock("@/server/lib/db", () => ({ default: vi.fn(async () => {}) }));

let handleApi: (request: Request) => Promise<Response>;

beforeAll(async () => {
	({ handleApi } = await import("@/server/http/app"));
});

const call = (path: string, init?: RequestInit) =>
	handleApi(new Request(`http://localhost${path}`, init));

describe("/api/v1 dispatcher", () => {
	it("answers unknown mounts with the legacy 'Route not found' body", async () => {
		const res = await call("/api/v1/does-not-exist");
		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({
			error: [{ msg: "Route not found", param: "server" }],
		});
	});

	it("answers CORS preflight without touching the router", async () => {
		const res = await call("/api/v1/user/login", {
			method: "OPTIONS",
			headers: { "access-control-request-headers": "authorization" },
		});
		expect(res.status).toBe(204);
		expect(res.headers.get("access-control-allow-origin")).toBe("*");
		expect(res.headers.get("access-control-allow-headers")).toBe(
			"authorization"
		);
	});

	it("requires auth on protected routes (401 with API error shape)", async () => {
		const res = await call("/api/v1/wallet");
		expect(res.status).toBe(401);
		const body = await res.json();
		expect(body.error[0]).toMatchObject({ param: "token" });
	});

	it("validates input with express-validator and reports {msg, param}", async () => {
		const res = await call("/api/v1/user/login", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({}),
		});
		expect(res.status).toBeGreaterThanOrEqual(400);
		const body = await res.json();
		expect(Array.isArray(body.error)).toBe(true);
		// express-validator v6 shape, one entry per failing field
		expect(body.error.map((e: any) => e.param)).toEqual(["email", "password"]);
		expect(body.error[0]).toMatchObject({
			msg: "Email/Telephone detail is required",
			location: "body",
		});
	});

	it("rate limits per IP with a JSON 429", async () => {
		const headers = { "x-forwarded-for": "203.0.113.9" };
		let last: Response | undefined;
		// An unmatched sub-path still counts against the mount's limiter, but
		// never reaches a handler (so no database is needed).
		for (let i = 0; i < 70; i++)
			last = await call("/api/v1/faqs/__unmatched__", { headers });
		expect(last!.status).toBe(429);
		expect(last!.headers.get("ratelimit-limit")).toBe("60");
		const body = await last!.json();
		expect(body.error[0].param).toBe("rate_limit");
	});
});
