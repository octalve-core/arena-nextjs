import { beforeEach, describe, expect, it, vi } from "vitest";
import { LOGOUT } from "@/client/store/Actions/ActionTypes";

/**
 * Signing out must put every slice of the store back to ITS OWN initial state. Several reducers that share a file
 * returned the first reducer's initial state instead (the notification list became the users' state, so after the
 * next sign-in `outgoing` was missing and sending a notification threw while adding it to the list).
 */
/** the store's reducers as they are when the app loads, with `stored` as the token already in the browser */
const load = async (stored: string | null) => {
	vi.resetModules();
	vi.stubGlobal("localStorage", {
		getItem: () => stored,
		setItem: () => {},
		removeItem: () => {},
	});
	return (await import("@/client/store/Reducer")).default as any;
};
let rootReducer: any;
let initial: Record<string, any>;
beforeEach(async () => {
	rootReducer = await load(null);
	initial = rootReducer(undefined, { type: "@@test/init" });
});

describe("signing out", () => {
	it("resets every slice of the store to its own initial state", () => {
		const dirty = Object.fromEntries(
			Object.keys(initial).map(k => [k, { leftOver: "from the last session" }])
		);
		const after: Record<string, any> = rootReducer(
			dirty as any,
			{
				type: LOGOUT,
			} as any
		);
		const notReset = Object.keys(initial).filter(
			k => JSON.stringify(after[k]) !== JSON.stringify(initial[k])
		);
		expect(notReset).toEqual([]);
	});

	it("forgets the token that was in the browser when the app loaded", async () => {
		const reducer = await load("token-from-the-last-visit");
		const loaded = reducer(undefined, { type: "@@test/init" });
		expect(loaded.auth.token).toBe("token-from-the-last-visit");
		expect(reducer(loaded, { type: LOGOUT }).auth.token).toBeNull();
	});

	it("adding a notification does not fail when the list was never loaded", () => {
		const added: Record<string, any> = rootReducer(
			{ ...initial, notifications: { isAdded: false } } as any,
			{
				type: "ADD_NOTIFICATONS",
				payload: { data: { _id: "new" }, msg: "Notification sent" },
			} as any
		);
		expect(added.notifications.outgoing).toEqual([{ _id: "new" }]);
	});

	it("leaves the notification list usable: a notification can be added straight after signing in again", () => {
		const signedOut: Record<string, any> = rootReducer(
			{ ...initial, notifications: { outgoing: [{ _id: "old" }] } } as any,
			{ type: LOGOUT } as any
		);
		const added: Record<string, any> = rootReducer(
			signedOut as any,
			{
				type: "ADD_NOTIFICATONS",
				payload: { data: { _id: "new" }, msg: "Notification sent" },
			} as any
		);
		expect(added.notifications.outgoing).toEqual([{ _id: "new" }]);
		expect(added.notifications.isAdded).toBe(true);
	});
});
