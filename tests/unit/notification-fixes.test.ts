import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";

const db = vi.hoisted(() => ({ updateMany: vi.fn() }));
vi.mock("@/server/models/notification.model", () => ({
	default: { updateMany: db.updateMany },
}));

beforeEach(() => vi.clearAllMocks());

describe("ISS-0011: removing my notifications pulls me from all three arrays", () => {
	it("sends ONE $pull holding recipients, isRead and isDeliveredTo (three $pull keys: only the last applied)", async () => {
		db.updateMany.mockResolvedValue({ modifiedCount: 2 });
		const { deleteNotificationsForMe } =
			await import("@/server/modules/notification/notification.controller");
		const res = new ApiResponse();
		await deleteNotificationsForMe(
			{ user: { _id: "u1" } } as unknown as ApiRequest,
			res
		);
		const out = res.toResponse();
		expect(out.status).toBe(200);
		expect(await out.json()).toEqual({ msg: "Notification removed" });
		const [filter, update] = db.updateMany.mock.calls[0];
		expect(filter).toMatchObject({ type: "notification" });
		expect(update).toEqual({
			$pull: { recipients: "u1", isRead: "u1", isDeliveredTo: "u1" },
		});
	});
});
