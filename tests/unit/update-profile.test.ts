import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ISS-0034: Settings > save sent the profile to `PUT /api/v1/user`, which is not a route (the profile is served at
 * /api/v1/user/register), so saving a profile always answered "Route not found".
 */
const http = vi.hoisted(() => ({ put: vi.fn(), post: vi.fn(), get: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("axios", () => ({ default: http }));
vi.mock("react-toastify", () => ({ toast }));
vi.stubGlobal("localStorage", {
	getItem: () => null,
	setItem: () => {},
	removeItem: () => {},
});

import { updateUser } from "@/client/store/Actions/AuthActions";

beforeEach(() => vi.clearAllMocks());

describe("updateUser (Settings > save)", () => {
	it("sends the profile to the route that serves it and reports the answer", async () => {
		http.put.mockResolvedValue({
			data: { msg: "Profile updated", data: { gender: "male" } },
		});
		const dispatch = vi.fn();
		await (updateUser as any)({ gender: "Male", bio: "hello" })(dispatch);
		expect(http.put).toHaveBeenCalledWith("/api/v1/user/register", {
			gender: "Male",
			bio: "hello",
		});
		expect(dispatch).toHaveBeenCalledWith({
			type: "UPDATE_USER",
			payload: { msg: "Profile updated", data: { gender: "male" } },
		});
		expect(toast.success).toHaveBeenCalledWith("Profile updated", {
			autoClose: 5000,
		});
	});

	it("shows the server's errors when it is refused", async () => {
		http.put.mockRejectedValue({
			response: { status: 400, data: { error: [{ msg: "Not allowed" }] } },
		});
		const dispatch = vi.fn();
		await (updateUser as any)({ bio: "x" })(dispatch);
		expect(dispatch).toHaveBeenCalledWith({ type: "UPDATE_USER_FAIL" });
		expect(toast.success).not.toHaveBeenCalled();
	});
});
