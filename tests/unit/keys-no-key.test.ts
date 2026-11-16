import { describe, expect, it, vi } from "vitest";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";

// "No API key yet" is a normal state: 200 with `data: null`, not a 404 (which showed as a failed request on
// every visit to the documentation page).
const findOne = vi.fn();
vi.mock("@/server/models/apikey.model", () => ({
	default: { findOne: (...a: unknown[]) => findOne(...a) },
}));

const req = (extra: Partial<ApiRequest> = {}) =>
	({
		user: { _id: "u1" },
		userAuth: "web",
		userDomain: "live",
		...extra,
	}) as unknown as ApiRequest;

describe("GET /api/v1/keys (fetchApikey)", () => {
	it("answers 200 with data: null when the user has no key yet", async () => {
		findOne.mockReturnValue({ select: () => Promise.resolve(null) });
		const { fetchApikey } =
			await import("@/server/modules/keys/keys.controller");
		const res = new ApiResponse();
		await fetchApikey(req(), res);
		const out = res.toResponse();
		expect(out.status).toBe(200);
		const body = await out.json();
		expect(body.data).toBeNull();
		expect(body.msg).toMatch(/not generated any api key/i);
		expect(body.error).toBeUndefined();
	});

	it("still returns the keys when they exist", async () => {
		findOne.mockReturnValue({
			select: () =>
				Promise.resolve({ live_key: "sk_live_x", test_key: "sk_test_x" }),
		});
		const { fetchApikey } =
			await import("@/server/modules/keys/keys.controller");
		const res = new ApiResponse();
		await fetchApikey(req(), res);
		const body = await res.toResponse().json();
		expect(body.data).toMatchObject({ live_key: "sk_live_x" });
	});

	it("still refuses the api channel", async () => {
		const { fetchApikey } =
			await import("@/server/modules/keys/keys.controller");
		const res = new ApiResponse();
		await fetchApikey(req({ userAuth: "api" }), res);
		expect(res.toResponse().status).toBe(400);
	});
});
