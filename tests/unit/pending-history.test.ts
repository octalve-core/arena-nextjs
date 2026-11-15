import axios from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadAllPending } from "@/client/store/Actions/UserActions";

// ISS-0027: manageWallet() called loadAllPending() with no type after every top-up; the server answers that with
// 404 "Wallet fund type not valid", and the URL it built had line breaks and tabs inside the query string.
vi.mock("axios");

describe("loadAllPending", () => {
	beforeEach(() => {
		vi.mocked(axios.get).mockReset();
		vi.mocked(axios.get).mockResolvedValue({ data: { data: [] } });
	});

	it("sends nothing when there is no type to ask for", async () => {
		const dispatch = vi.fn();
		await loadAllPending()(dispatch);
		await loadAllPending({})(dispatch);
		expect(axios.get).not.toHaveBeenCalled();
		expect(dispatch).not.toHaveBeenCalled();
	});

	it("asks for one type with a clean query string", async () => {
		await loadAllPending({ type: "transfer" })(vi.fn());
		expect(axios.get).toHaveBeenCalledWith(
			"/api/v1/wallet/manage-pending-history?type=transfer"
		);
	});

	it("adds limit and search, encoded, only when given", async () => {
		await loadAllPending({ type: "card", limit: 20, search: "a b&c" })(vi.fn());
		expect(axios.get).toHaveBeenCalledWith(
			"/api/v1/wallet/manage-pending-history?type=card&limit=20&search=a+b%26c"
		);
	});
});
