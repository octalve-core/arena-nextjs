import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { formatLog, logThreshold } from "@/server/lib/logger";
import { requestIdOf } from "@/server/lib/request-id";

vi.mock("@/server/lib/db", () => ({ default: vi.fn(async () => {}) }));

describe("log lines", () => {
	const at = () => new Date("2026-11-17T10:00:00.000Z");

	it("are one JSON object with the time, the level, the event and the fields given", () => {
		const line = formatLog(
			"info",
			"api.request",
			{ requestId: "abc-12345", status: 200 },
			{ LOG_LEVEL: "info" },
			at
		);
		expect(JSON.parse(line!)).toEqual({
			ts: "2026-11-17T10:00:00.000Z",
			level: "info",
			event: "api.request",
			requestId: "abc-12345",
			status: 200,
		});
		expect(line).not.toContain("\n");
	});

	it("honour LOG_LEVEL: below the threshold nothing is written, and `silent` writes nothing at all", () => {
		const env = { LOG_LEVEL: "warn" };
		expect(formatLog("info", "x", {}, env)).toBeNull();
		expect(formatLog("warn", "x", {}, env)).not.toBeNull();
		expect(formatLog("error", "x", {}, { LOG_LEVEL: "silent" })).toBeNull();
		expect(formatLog("debug", "x", {}, { LOG_LEVEL: "debug" })).not.toBeNull();
	});

	it("default to info, and to silent under the test runner unless asked", () => {
		expect(logThreshold({})).toBe(logThreshold({ LOG_LEVEL: "info" }));
		expect(logThreshold({ VITEST: "true" })).toBe(
			logThreshold({ LOG_LEVEL: "silent" })
		);
		expect(logThreshold({ VITEST: "true", LOG_LEVEL: "info" })).toBe(
			logThreshold({ LOG_LEVEL: "info" })
		);
		expect(logThreshold({ LOG_LEVEL: "nonsense" })).toBe(
			logThreshold({ LOG_LEVEL: "info" })
		);
	});
});

describe("request ids", () => {
	it("keep a plain id sent by a proxy or the caller", () => {
		expect(requestIdOf("req_1234.abcd-EF")).toBe("req_1234.abcd-EF");
	});

	it("replace anything missing, too short or too long, or carrying characters that do not belong in a log", () => {
		const make = () => "generated-id-1";
		for (const bad of [
			undefined,
			null,
			"",
			"short",
			"x".repeat(65),
			"has space in it",
			"line\nbreak-12345",
			'quote"-12345678',
		])
			expect(requestIdOf(bad as any, make)).toBe("generated-id-1");
	});

	it("make a new id each time by default", () => {
		expect(requestIdOf(null)).not.toBe(requestIdOf(null));
	});
});

describe("the API leaves an id and one log line per request", () => {
	let handleApi: (request: Request) => Promise<Response>;
	beforeAll(async () => {
		({ handleApi } = await import("@/server/http/app"));
	});
	afterEach(() => vi.unstubAllEnvs());

	const lines = (spy: ReturnType<typeof vi.spyOn>) =>
		spy.mock.calls.map(call => JSON.parse(String(call[0])));

	it("answers carry X-Request-Id (exposed to browsers), and the caller's plain id is kept", async () => {
		vi.stubEnv("LOG_LEVEL", "silent");
		const generated = await handleApi(
			new Request("http://localhost/api/v1/nowhere")
		);
		expect(generated.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
		expect(generated.headers.get("access-control-expose-headers")).toContain(
			"X-Request-Id"
		);
		const kept = await handleApi(
			new Request("http://localhost/api/v1/nowhere", {
				headers: { "x-request-id": "from-proxy-0001" },
			})
		);
		expect(kept.headers.get("x-request-id")).toBe("from-proxy-0001");
	});

	it("logs method, path, status and time, and never the query, the body or a token", async () => {
		vi.stubEnv("LOG_LEVEL", "info");
		const spy = vi.spyOn(console, "log").mockImplementation(() => {});
		await handleApi(
			new Request("http://localhost/api/v1/nowhere?token=SECRET-TOKEN-1", {
				method: "POST",
				headers: {
					authorization: "Bearer SECRET-BEARER",
					"content-type": "application/json",
					"x-request-id": "trace-me-000001",
				},
				body: JSON.stringify({ password: "SECRET-PASSWORD" }),
			})
		);
		const written = spy.mock.calls.map(c => String(c[0])).join("\n");
		spy.mockRestore();
		expect(written).not.toMatch(/SECRET/);
		const [line] = written.split("\n").map(l => JSON.parse(l));
		expect(line).toMatchObject({
			level: "info",
			event: "api.request",
			requestId: "trace-me-000001",
			method: "POST",
			path: "/api/v1/nowhere",
			status: 400,
		});
		expect(typeof line.ms).toBe("number");
	});

	it("logs an unexpected failure as an error with the id and the stack, and answers 500 with the same id", async () => {
		vi.stubEnv("LOG_LEVEL", "info");
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("ACCESS_TOKEN_SECRET", "short");
		const out = vi.spyOn(console, "log").mockImplementation(() => {});
		const err = vi.spyOn(console, "error").mockImplementation(() => {});
		const res = await handleApi(
			new Request("http://localhost/api/v1/faqs", {
				headers: { "x-request-id": "boom-request-01" },
			})
		);
		const errors = lines(err);
		const infos = lines(out);
		out.mockRestore();
		err.mockRestore();
		expect(res.status).toBe(500);
		expect(res.headers.get("x-request-id")).toBe("boom-request-01");
		const failure = errors.find(l => l.event === "api.unhandled");
		expect(failure).toMatchObject({
			level: "error",
			requestId: "boom-request-01",
			path: "/api/v1/faqs",
		});
		expect(failure.error).toMatch(/ACCESS_TOKEN_SECRET/);
		expect(failure.stack).toContain("Error");
		// the access line for the same request is an error-level line too, so one alert rule sees both
		expect(
			errors.some(l => l.event === "api.request" && l.status === 500)
		).toBe(true);
		expect(infos).toEqual([]);
	});
});
