import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ISS-0082: after an action the screen has to say what the server says now. Settling a purchase put the old row back
 * in the list and then asked for another list than the one on screen; counts and totals kept their old number.
 */
const http = vi.hoisted(() => {
	// the store reads the saved token as it loads
	vi.stubGlobal("localStorage", { getItem: () => null });
	return { put: vi.fn(), get: vi.fn() };
});
vi.mock("axios", () => ({ default: http }));
vi.mock("react-toastify", () => ({
	toast: { error: vi.fn(), success: vi.fn() },
}));

import { manageTransaction } from "@/client/store/Actions/GeneralAction";
import rootReducer from "@/client/store/Reducer";

const row = (_id: string, statusText = "pending") => ({ _id, statusText });
const page = (data: unknown[]) => ({
	data: { data, paginate: { result: data.length, total: data.length } },
});

/** a store that also runs thunks, as the app's does */
const store = (
	state: any = rootReducer(undefined, { type: "@@test" } as any)
) => {
	const running: Promise<unknown>[] = [];
	const dispatch = (action: any): any => {
		if (typeof action === "function") {
			const run = Promise.resolve(action(dispatch));
			running.push(run);
			return run;
		}
		state = rootReducer(state, action);
	};
	const settled = async () => {
		for (let i = 0; i < running.length; i++) await running[i];
	};
	return { dispatch, settled, get: (): any => state };
};
const asked = () =>
	http.get.mock.calls.map(([url]) => String(url).replace(/\s/g, ""));

beforeEach(() => {
	http.put.mockReset().mockResolvedValue({ data: { msg: "done" } });
	http.get.mockReset().mockResolvedValue(page([]));
});

describe("settling a purchase asks again for the list on screen", () => {
	it.each([
		[
			"all",
			{ streamline: "day", limit: 1000 },
			"/api/v1/transactions?type=all&limit=1000&streamline=day",
		],
		[
			"all",
			{ search: "0803", streamline: "month" },
			"/api/v1/transactions?type=all&search=0803&streamline=month",
		],
		[
			"all",
			{ streamline: "day", filter: "&network=MTN" },
			"/api/v1/transactions?type=all&streamline=day&network=MTN",
		],
		[
			"airtime",
			{ search: "0803" },
			"/api/v1/transactions?type=airtime&search=0803",
		],
		[
			"",
			{ streamline: "month" },
			"/api/v1/transactions/data?type=all&streamline=month",
		],
		["purchase", { id: "u1" }, "/api/v1/user/manage-users/u1?type=purchase"],
	])("type %j with %j", async (type, criteria, url) => {
		const { dispatch, settled } = store();
		await dispatch(
			manageTransaction(row("t1"), type, criteria, null, "mark-fail")
		);
		await settled();
		expect(asked()).toContain(url);
		// and for the totals above the list
		expect(asked()).toContain("/api/v1/wallet/manage-wallet");
	});

	it("shows what the server answers, not the row as it was", async () => {
		const { dispatch, settled, get } = store();
		dispatch({
			type: "GET_DAY_TRANSACTIONS",
			payload: page([row("t1"), row("t2")]).data,
		});
		http.get.mockResolvedValue(page([row("t1", "failed"), row("t2")]));
		await dispatch(
			manageTransaction(
				row("t1"),
				"all",
				{ streamline: "day" },
				null,
				"mark-fail"
			)
		);
		await settled();
		expect(get().general.day_transactions).toEqual([
			row("t1", "failed"),
			row("t2"),
		]);
	});

	it("takes every deleted row away, not only the last one ticked", async () => {
		const { dispatch, settled, get } = store();
		dispatch({
			type: "GET_DAY_TRANSACTIONS",
			payload: page([row("t1"), row("t2"), row("t3")]).data,
		});
		http.get.mockRejectedValue({ message: "offline" }); // so only the store's own change shows
		await dispatch(
			manageTransaction(
				[row("t1"), row("t2")],
				"all",
				{ streamline: "day" },
				"multiple",
				"mark-delete"
			)
		);
		await settled();
		expect(get().general.day_transactions).toEqual([row("t3")]);
	});
});

describe("counts follow the lists", () => {
	const counts = (n: number) => ({ result: n, total: n });

	it("a sent notification counts as outgoing, a deleted one leaves its own list", () => {
		const { dispatch, get } = store();
		dispatch({ type: "GET_NOTIFICATONS", payload: page([row("in")]).data });
		dispatch({ type: "GET_MY_NOTIFICATONS", payload: page([]).data });
		dispatch({ type: "ADD_NOTIFICATONS", payload: { data: row("out") } });
		expect(get().notifications.paginate).toEqual(counts(1));
		expect(get().notifications.paginate2).toEqual(counts(1));
		dispatch({ type: "DELETE_NOTIFICATONS", payload: row("out") });
		expect(get().notifications.paginate).toEqual(counts(1));
		expect(get().notifications.paginate2).toEqual(counts(0));
		dispatch({ type: "DELETE_NOTIFICATONS", payload: row("in") });
		expect(get().notifications.paginate).toEqual(counts(0));
	});

	it("a deleted user is no longer counted", () => {
		const { dispatch, get } = store();
		dispatch({
			type: "GET_ALL_USERS",
			payload: page([row("a"), row("b")]).data,
		});
		dispatch({ type: "DELETE_USER", payload: row("a") });
		expect(get().users.users).toEqual([row("b")]);
		expect(get().users.paginate).toEqual(counts(1));
	});

	it("an approved upgrade shows on the person's other requests", () => {
		const { dispatch, get } = store();
		const request = (_id: string, user: string, privilege = "user") => ({
			_id,
			user: { _id: user, privilege },
		});
		dispatch({
			type: "GET_UPGRADE",
			payload: [request("1", "ada"), request("2", "ada"), request("3", "bola")],
		});
		dispatch({
			type: "UPDATE_UPGRADE",
			payload: request("1", "ada", "reseller"),
		});
		expect(get().upgrade.upgrade).toEqual([
			request("1", "ada", "reseller"),
			request("2", "ada", "reseller"),
			request("3", "bola"),
		]);
	});
});
