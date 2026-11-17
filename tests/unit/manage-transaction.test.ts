import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The transaction details dialog closes when the agent's action worked and stays when it was refused. It used to
 * close through flags that stayed true after the first action, so from the second action on the dialog stayed open
 * on stale details. The thunk now says whether it worked.
 */
const http = vi.hoisted(() => ({ put: vi.fn() }));
vi.mock("axios", () => ({ default: http }));
vi.mock("react-toastify", () => ({
	toast: { error: vi.fn(), success: vi.fn() },
}));

import { manageTransaction } from "@/client/store/Actions/GeneralAction";

const tx = { _id: "t1" };
const run = (...args: any[]) => {
	const dispatch = vi.fn();
	// the thunks dispatch plain actions and other thunks; only the plain ones matter here
	const result = (manageTransaction as any)(...args)(dispatch);
	return { result, dispatch };
};

beforeEach(() => {
	http.put.mockReset();
});

describe("manageTransaction", () => {
	it("resolves true and reports the answer when a single transaction was marked", async () => {
		http.put.mockResolvedValue({ data: { msg: "Transaction marked failed" } });
		const { result, dispatch } = run(tx, "all", {}, null, "mark-fail");
		await expect(result).resolves.toBe(true);
		expect(http.put).toHaveBeenCalledWith("/api/v1/transactions/t1/mark-fail");
		expect(dispatch).toHaveBeenCalledWith({
			type: "SET_SUCCESS",
			payload: "Transaction marked failed",
		});
	});

	it("resolves true for several at once, sending their ids", async () => {
		http.put.mockResolvedValue({ data: { msg: "done" } });
		const { result } = run(
			[tx, { _id: "t2" }],
			"all",
			{},
			"multiple",
			"mark-delete"
		);
		await expect(result).resolves.toBe(true);
		expect(http.put).toHaveBeenCalledWith("/api/v1/transactions/mark-delete", {
			id: ["t1", "t2"],
		});
	});

	it("resolves false and shows the error when the server refuses", async () => {
		http.put.mockRejectedValue({
			response: { status: 400, data: { error: [{ msg: "Already settled" }] } },
		});
		const { result, dispatch } = run(tx, "all", {}, null, "mark-success");
		await expect(result).resolves.toBe(false);
		expect(dispatch).toHaveBeenCalledWith(
			expect.objectContaining({ type: "UPDATE_TRANSACTION_FAIL" })
		);
	});
});
