import { describe, expect, it } from "vitest";
import { Router } from "@/server/http/router";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";

const makeReq = (method: string, path: string): ApiRequest => ({
	method,
	path,
	baseUrl: "/api/v1/test",
	originalUrl: `/api/v1/test${path}`,
	ip: "127.0.0.1",
	body: {},
	query: {},
	params: {},
	headers: {},
	cookies: {},
	header: () => undefined,
	get: () => undefined,
});

describe("Router (Express-compatible)", () => {
	it("matches verbs and :params, decoding values", async () => {
		const router = new Router();
		router
			.route("/items/:id")
			.get((req, res) => res.json({ id: req.params.id }));

		const res = new ApiResponse();
		const handled = await router.handle(makeReq("GET", "/items/a%20b"), res);

		expect(handled).toBe(true);
		const out = res.toResponse();
		expect(out.status).toBe(200);
		expect(await out.json()).toEqual({ id: "a b" });
	});

	it("runs middleware in order and flattens nested arrays (validator chains)", async () => {
		const order: string[] = [];
		const router = new Router();
		router.post(
			"/x",
			(_req, _res, next) => (order.push("auth"), next()),
			[(_req, _res, next) => (order.push("validate"), next())],
			(_req, res) => (order.push("handler"), res.status(201).json({ ok: true }))
		);

		const res = new ApiResponse();
		await router.handle(makeReq("POST", "/x"), res);

		expect(order).toEqual(["auth", "validate", "handler"]);
		expect(res.toResponse().status).toBe(201);
	});

	it("stops the chain when middleware responds", async () => {
		let reached = false;
		const router = new Router();
		router.get(
			"/secret",
			(_req, res) => res.status(401).json({ error: [{ msg: "no" }] }),
			(_req, res) => ((reached = true), res.json({}))
		);

		const res = new ApiResponse();
		await router.handle(makeReq("GET", "/secret"), res);

		expect(reached).toBe(false);
		expect(res.toResponse().status).toBe(401);
	});

	it("returns false for unknown paths and wrong methods", async () => {
		const router = new Router();
		router.get("/a", (_req, res) => res.json({}));

		expect(await router.handle(makeReq("GET", "/b"), new ApiResponse())).toBe(
			false
		);
		expect(await router.handle(makeReq("POST", "/a"), new ApiResponse())).toBe(
			false
		);
	});

	it("falls through to the next matching route when a chain calls next() last", async () => {
		const router = new Router();
		router.get("/:name", (_req, _res, next) => next());
		router.get("/hello", (_req, res) => res.json({ via: "second" }));

		const res = new ApiResponse();
		expect(await router.handle(makeReq("GET", "/hello"), res)).toBe(true);
		expect(await res.toResponse().json()).toEqual({ via: "second" });
	});

	it("propagates thrown and rejected errors to the caller", async () => {
		const router = new Router();
		router.get("/boom", () => {
			throw new Error("sync boom");
		});
		router.get("/async-boom", async () => {
			throw new Error("async boom");
		});

		await expect(
			router.handle(makeReq("GET", "/boom"), new ApiResponse())
		).rejects.toThrow("sync boom");
		await expect(
			router.handle(makeReq("GET", "/async-boom"), new ApiResponse())
		).rejects.toThrow("async boom");
	});

	it("lets handlers wrap res.status/res.json (idempotency middleware pattern)", async () => {
		const seen: unknown[] = [];
		const router = new Router();
		router.post(
			"/pay",
			(_req, res, next) => {
				const originalJson = res.json.bind(res);
				res.json = body => (seen.push(body), originalJson(body));
				next();
			},
			(_req, res) => res.status(200).json({ paid: true })
		);

		const res = new ApiResponse();
		await router.handle(makeReq("POST", "/pay"), res);

		expect(seen).toEqual([{ paid: true }]);
		expect(await res.toResponse().json()).toEqual({ paid: true });
	});
});

describe("ApiResponse", () => {
	it("throws on a second send, like Express (ERR_HTTP_HEADERS_SENT)", () => {
		const res = new ApiResponse();
		res.json({ a: 1 });
		expect(() => res.json({ b: 2 })).toThrow(/headers/i);
	});

	it("defaults to 200 and serialises JSON", async () => {
		const res = new ApiResponse().json({ msg: "hi" });
		const out = res.toResponse();
		expect(out.status).toBe(200);
		expect(out.headers.get("content-type")).toContain("application/json");
		expect(await out.json()).toEqual({ msg: "hi" });
	});
});
