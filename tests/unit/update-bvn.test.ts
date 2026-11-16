import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";

/**
 * ISS-0033: "Update BVN" in Settings never answered unless the person had a Monnify reserved account AND Monnify
 * was configured AND its login succeeded, so the button span forever; and the BVN was not checked at all.
 * In-memory fakes: no database, no Monnify.
 */
const s = vi.hoisted(() => ({
	users: [] as any[],
	wallet: null as any,
	axiosPost: vi.fn(),
	axiosPut: vi.fn(),
}));

vi.mock("@/server/models/user.model", () => ({
	default: {
		findOne: async (q: any) =>
			s.users.find(
				u =>
					u.bvn === q.bvn &&
					(!q._id?.$ne || String(u._id) !== String(q._id.$ne))
			) ?? null,
		findByIdAndUpdate: async (id: string, update: any) => {
			const user = s.users.find(u => u._id === id);
			if (user) Object.assign(user, update);
			return user;
		},
	},
}));
vi.mock("@/server/models/wallet.model", () => ({
	default: { findOne: async () => s.wallet },
}));
vi.mock("axios", () => ({
	default: { post: s.axiosPost, put: s.axiosPut, get: vi.fn() },
}));

const update = async (bvn: unknown, userAuth = "web") => {
	const { updateBvn } = await import("@/server/modules/user/user.controller");
	const res = new ApiResponse();
	await updateBvn(
		{
			body: { bvn },
			user: { _id: "tunde" },
			userAuth,
		} as unknown as ApiRequest,
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};
const tunde = () => s.users.find(u => u._id === "tunde");

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, "log").mockImplementation(() => {});
	s.users = [
		{ _id: "tunde", bvn: "22334455667" },
		{ _id: "bola", bvn: "11111111111" },
	];
	s.wallet = { user: "tunde", wallet_id: "8098765432" };
	s.axiosPost.mockResolvedValue({
		data: { responseBody: { accessToken: "monnify-token" } },
	});
	s.axiosPut.mockResolvedValue({ data: {} });
});
afterEach(() => vi.unstubAllEnvs());

describe("updating a BVN", () => {
	it("is saved and answered when the person has no Monnify account (it used to never answer)", async () => {
		const r = await update("33445566778");
		expect(r).toEqual({ status: 200, body: { msg: "updated successfully" } });
		expect(tunde().bvn).toBe("33445566778");
		expect(s.axiosPut).not.toHaveBeenCalled();
	});

	it("ignores spaces, and refuses anything that is not 11 digits without saving", async () => {
		expect((await update("334 455 667 78")).status).toBe(200);
		expect(tunde().bvn).toBe("33445566778");
		for (const bad of [
			"1234567890",
			"123456789012",
			"1234567890a",
			"",
			undefined,
		]) {
			const r = await update(bad);
			expect(r.status).toBe(400);
			expect(r.body).toEqual({ msg: "BVN must be 11 digits", param: "bvn" });
		}
		expect(tunde().bvn).toBe("33445566778");
	});

	it("saving your own BVN again is not a conflict", async () => {
		const r = await update("22334455667");
		expect(r.status).toBe(200);
		expect(tunde().bvn).toBe("22334455667");
	});

	it("refuses a BVN somebody already has", async () => {
		const r = await update("11111111111");
		expect(r).toEqual({
			status: 400,
			body: { msg: "Bvn already exist", param: "bvn" },
		});
		expect(tunde().bvn).toBe("22334455667");
	});

	it("is not offered on the API channel", async () => {
		expect((await update("33445566778", "api")).status).toBe(400);
		expect(tunde().bvn).toBe("22334455667");
	});
});

describe("updating a BVN with a Monnify reserved account", () => {
	beforeEach(() => {
		s.wallet = {
			user: "tunde",
			wallet_id: "8098765432",
			monnifyAccount: { accountReference: "8098765432" },
		};
		vi.stubEnv("MONNIFY_API_KEY", "key");
		vi.stubEnv("MONNIFY_SECRET_KEY", "secret");
		vi.stubEnv("MONNIFY_API_ENDPOINT", "https://monnify.example.test");
	});

	it("is verified with Monnify first, then saved", async () => {
		const r = await update("33445566778");
		expect(r.status).toBe(200);
		expect(s.axiosPut).toHaveBeenCalledWith(
			"/api/v1/bank-transfer/reserved-accounts/8098765432/kyc-info",
			{ bvn: "33445566778" },
			expect.objectContaining({
				headers: { Authorization: "Bearer monnify-token" },
			})
		);
		expect(tunde().bvn).toBe("33445566778");
	});

	it("is not saved when Monnify refuses it", async () => {
		s.axiosPut.mockRejectedValue({ response: { data: { message: "no" } } });
		const r = await update("33445566778");
		expect(r).toEqual({
			status: 500,
			body: { msg: "BVN Verification Failed" },
		});
		expect(tunde().bvn).toBe("22334455667");
	});

	it("is answered, and not saved, when Monnify cannot be reached at all (it used to never answer)", async () => {
		s.axiosPost.mockRejectedValue(new Error("connect ECONNREFUSED"));
		const r = await update("33445566778");
		expect(r).toEqual({
			status: 500,
			body: { msg: "BVN Verification Failed" },
		});
		expect(s.axiosPut).not.toHaveBeenCalled();
		expect(tunde().bvn).toBe("22334455667");
	});
});
