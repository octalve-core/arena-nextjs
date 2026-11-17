import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";
import { emulateUnitOfWork } from "./helpers/unit-of-work";

/**
 * The agent's two decisions that pay or charge a customer: approving an upgrade request (the fee is taken from the
 * customer's wallet) and completing an airtime-to-cash conversion (the customer's wallet is credited). Driven
 * through the controllers and judged by FINAL STATE: in-memory wallets that emulate $inc and $gte guards,
 * collections that hand out copies (as a database does), and the records written. No database.
 */
const s = vi.hoisted(() => ({
	wallets: {} as Record<string, any>,
	users: {} as Record<string, any>,
	histories: [] as any[],
	requests: [] as any[],
	conversions: [] as any[],
	routes: [] as any[],
	notifications: [] as any[],
	usecase: [] as any[],
	failHistory: false,
	failNotification: false,
	failUserUpdate: false,
	seq: 0,
}));
// what a failed unit of work puts back (there is no database here)
emulateUnitOfWork(s, [
	"wallets",
	"users",
	"histories",
	"requests",
	"conversions",
]);

const matches = (doc: any, filter: any) =>
	Object.entries(filter).every(([k, cond]: [string, any]) => {
		const value = k.split(".").reduce((o, part) => o?.[part], doc);
		if (cond && typeof cond === "object" && "$gte" in cond)
			return value >= cond.$gte;
		return String(value) === String(cond);
	});
/** a query: awaiting it gives the document, `.populate()` swaps the user id for the user */
const query = (doc: any) => ({
	then: (a: any, b: any) => Promise.resolve(doc).then(a, b),
	populate: () =>
		Promise.resolve(
			doc ? { ...doc, user: s.users[doc.user] ?? doc.user } : null
		),
});
const collection = (
	store: () => any[],
	prefix: string,
	fails?: () => boolean,
	/** what the schema fills in when a new document does not say */
	defaults: object = {}
) =>
	Object.assign(
		class {
			_id: string;
			constructor(d: any) {
				Object.assign(this, defaults, d);
				this._id = `${prefix}${++s.seq}`;
			}
			save() {
				if (fails?.())
					return Promise.reject(new Error(`${prefix} save failed`));
				store().push(this);
				return Promise.resolve(this);
			}
		},
		{
			find: async () => [],
			findOne: async (q: any) => {
				const doc = store().find(d => matches(d, q));
				return doc ? { ...doc } : null;
			},
			findById: (id: string) => {
				const doc = store().find(d => d._id === id);
				return query(doc ? { ...doc } : null);
			},
			findByIdAndUpdate: async (id: string, update: any) => {
				const doc = store().find(d => d._id === id);
				if (doc) Object.assign(doc, update);
				return doc ?? null;
			},
			findOneAndUpdate: async (filter: any, update: any) => {
				const doc = store().find(d => matches(d, filter));
				if (!doc) return null;
				const before = { ...doc };
				Object.assign(doc, update);
				return before;
			},
			findByIdAndDelete: async (id: string) => {
				const list = store();
				list.splice(0, list.length, ...list.filter(x => x._id !== id));
			},
		}
	);

vi.mock("@/server/models/wallet.model", () => ({
	default: {
		findOne: async (q: any) => {
			const w = Object.values(s.wallets).find(x => matches(x, q));
			return w ? { ...w } : null;
		},
		findOneAndUpdate: async (filter: any, update: any) => {
			const w = Object.values(s.wallets).find(x => matches(x, filter));
			if (!w) return null;
			for (const [k, v] of Object.entries(update.$inc ?? {}))
				w[k] = Number(w[k] ?? 0) + Number(v);
			return { ...w };
		},
	},
}));
vi.mock("@/server/models/wallet-history.model", () => ({
	default: collection(
		() => s.histories,
		"h",
		() => s.failHistory
	),
}));
vi.mock("@/server/models/become-agent.model", () => ({
	default: collection(() => s.requests, "r", undefined, {
		status: false,
		statusText: "pending",
	}),
}));
vi.mock("@/server/models/airtime-converter.model", () => ({
	default: collection(() => s.conversions, "c"),
}));
vi.mock("@/server/models/conversion-number.model", () => ({
	default: { findOne: async (q: any) => s.routes.find(r => matches(r, q)) },
}));
vi.mock("@/server/models/notification.model", () => ({
	default: collection(
		() => s.notifications,
		"n",
		() => s.failNotification
	),
}));
vi.mock("@/server/models/user.model", () => ({
	default: {
		findById: (id: string) => query(s.users[id] ?? null),
		find: async (q: any = {}) =>
			Object.values(s.users).filter(u => matches(u, q)),
		findByIdAndUpdate: async (id: string, update: any) => {
			if (s.failUserUpdate) throw new Error("user update failed");
			if (s.users[id]) Object.assign(s.users[id], update);
			return s.users[id];
		},
	},
}));
vi.mock("@/server/models/use-case.model", () => ({
	default: { find: async () => s.usecase },
}));
vi.mock("@/server/middleware/auth", () => ({
	isValidObjectId: (id: string) => /^[a-z0-9]+$/i.test(String(id)),
}));
vi.stubEnv("AGENT_ACCOUNT_NAME", "DataArena");

const call = async (
	module: "upgrade/upgrade" | "airtime/airtime-converter",
	handler: string,
	params: object,
	body: object = {},
	userDomain = "live",
	as = "ada"
) => {
	const controller: Record<string, any> =
		module === "upgrade/upgrade"
			? await import("@/server/modules/upgrade/upgrade.controller")
			: await import("@/server/modules/airtime/airtime-converter.controller");
	const res = new ApiResponse();
	await controller[handler](
		{
			body,
			params,
			query: {},
			user: s.users[as],
			userAuth: "web",
			userDomain,
			deviceInfo: {},
			header: () => "token",
		} as unknown as ApiRequest,
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};
const approve = (id: string) =>
	call("upgrade/upgrade", "approveBecomeAnAgentTopUser", { id });
const decline = (id: string, reason = "Not yet") =>
	call("upgrade/upgrade", "declineBecomeAnAgentTopUser", { id }, { reason });
const complete = (id: string, domain = "live") =>
	call("airtime/airtime-converter", "successUpdate", { id }, {}, domain);
const ask = (as: string, privilege: string, businessName = `${as} ventures`) =>
	call(
		"upgrade/upgrade",
		"becomeAnAgentTopUser",
		{},
		{ privilege, businessName, stateOfResidence: "Lagos" },
		"live",
		as
	);
const error = (r: { body: any }) => r.body?.error?.[0];
const wallet = (id: string) => s.wallets[id];
const request = (id: string) => s.requests.find(r => r._id === id);
const conversion = (id: string) => s.conversions.find(c => c._id === id);

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, "log").mockImplementation(() => {});
	s.users = {
		ada: {
			_id: "ada",
			firstName: "Ada",
			lastName: "Owner",
			privilege: "agent",
		},
		tunde: {
			_id: "tunde",
			firstName: "Tunde",
			lastName: "Bello",
			privilege: "user",
		},
	};
	s.wallets = {
		tunde: { user: "tunde", available: 20_000, bonus: 0, commission: 0 },
		ada: { user: "ada", available: 0, bonus: 0, commission: 0 },
	};
	s.histories = [];
	s.notifications = [];
	s.requests = [
		{
			_id: "rReseller",
			user: "tunde",
			privilege: "reseller",
			status: false,
			statusText: "pending",
		},
		{
			_id: "rTop",
			user: "tunde",
			privilege: "topuser",
			status: false,
			statusText: "pending",
		},
	];
	s.conversions = [
		{
			_id: "cWallet",
			user: "tunde",
			network: "MTN",
			amount: 1000,
			returnAmount: 249.75,
			credit_mode: "wallet",
			status: false,
			statusText: "pending",
		},
		{
			_id: "cBank",
			user: "tunde",
			network: "MTN",
			amount: 1000,
			returnAmount: 800,
			credit_mode: "bank",
			status: false,
			statusText: "pending",
		},
	];
	s.routes = [{ network: "MTN", percentage: 80, telephone: "08000000000" }];
	s.usecase = [{ resellerUpgradeFee: 5000, topuserUpgradeFee: 12_000 }];
	s.failHistory = false;
	s.failNotification = false;
	s.failUserUpdate = false;
	s.seq = 0;
});

describe("approving a request to become a reseller or top user", () => {
	it("takes the fee, records it with the balances that resulted, upgrades the person and tells them", async () => {
		const r = await approve("rReseller");
		expect(r).toMatchObject({
			status: 200,
			body: { msg: "Bello upgraded to reseller" },
		});
		expect(wallet("tunde").available).toBe(15_000);
		expect(s.users.tunde.privilege).toBe("reseller");
		expect(request("rReseller")).toMatchObject({
			status: true,
			statusText: "approved",
		});
		expect(s.histories).toHaveLength(1);
		expect(s.histories[0]).toMatchObject({
			user: "tunde",
			transaction: "rReseller",
			usage: "upgrade",
			amount: 5000,
			prevBalance: 20_000,
			balance: 15_000,
			transPath: "BecomeAgent",
		});
		expect(s.notifications).toHaveLength(1);
		expect(s.notifications[0]).toMatchObject({
			recipients: ["tunde"],
			message: "Your request to be a reseller has been approved",
		});
	});

	it("uses the top user fee for a top user", async () => {
		await approve("rTop");
		expect(wallet("tunde").available).toBe(8000);
		expect(s.users.tunde.privilege).toBe("topuser");
	});

	it("refuses when the wallet cannot pay the fee, and changes nothing", async () => {
		wallet("tunde").available = 4000;
		const r = await approve("rReseller");
		expect(r.status).toBe(400);
		expect(error(r).msg).toBe(
			"User currently do not have sufficient wallet fund to proceed. Wallet: NGN 4,000.00; Fee: NGN 5,000.00"
		);
		expect(wallet("tunde").available).toBe(4000);
		expect(s.users.tunde.privilege).toBe("user");
		expect(request("rReseller")).toMatchObject({ status: false });
		expect(s.histories).toHaveLength(0);
	});

	it("refuses an unknown request, an answered request and a fee that is not set, and charges nothing", async () => {
		expect(error(await approve("nothere")).msg).toBe("Request data not found");
		s.usecase = [{}];
		expect((await approve("rReseller")).status).toBe(400);
		expect(wallet("tunde").available).toBe(20_000);
		s.usecase = [{ resellerUpgradeFee: 5000 }];
		await approve("rReseller");
		const again = await approve("rReseller");
		expect(error(again).msg).toBe("Request data already responded to");
		expect(wallet("tunde").available).toBe(15_000);
	});

	it("two approvals at the same moment charge the fee once", async () => {
		const [a, b] = await Promise.all([
			approve("rReseller"),
			approve("rReseller"),
		]);
		expect([a.status, b.status].sort()).toEqual([200, 404]);
		expect(wallet("tunde").available).toBe(15_000);
		expect(s.histories).toHaveLength(1);
		expect(s.notifications).toHaveLength(1);
	});

	it("when the money is only there for one of two requests, the other is left open and nothing is lost", async () => {
		wallet("tunde").available = 12_000;
		const [a, b] = await Promise.all([approve("rTop"), approve("rReseller")]);
		// the top user fee (12,000) takes everything, so the reseller fee (5,000) cannot be taken: its
		// request is reopened, not approved without payment
		const wins = [a, b].filter(r => r.status === 200).length;
		expect(wins).toBe(1);
		expect(wallet("tunde").available).toBeGreaterThanOrEqual(0);
		const approved = s.requests.filter(r => r.status);
		expect(approved).toHaveLength(1);
		expect(s.histories).toHaveLength(1);
		const [loser] = s.requests.filter(r => !r.status);
		expect(loser).toMatchObject({ status: false, statusText: "pending" });
		expect(wallet("tunde").available).toBe(12_000 - s.histories[0].amount);
	});

	it("gives the fee back and reopens the request when it cannot be recorded", async () => {
		s.failHistory = true;
		const r = await approve("rReseller");
		expect(r.status).toBe(500);
		expect(wallet("tunde").available).toBe(20_000);
		expect(s.users.tunde.privilege).toBe("user");
		expect(request("rReseller")).toMatchObject({
			status: false,
			statusText: "pending",
		});
		expect(s.histories).toHaveLength(0);
	});

	it("gives the fee back, removes its record and reopens the request when the person cannot be upgraded", async () => {
		s.failUserUpdate = true;
		const r = await approve("rReseller");
		expect(r.status).toBe(500);
		expect(wallet("tunde").available).toBe(20_000);
		expect(s.histories).toHaveLength(0);
		expect(s.users.tunde.privilege).toBe("user");
		expect(request("rReseller")).toMatchObject({
			status: false,
			statusText: "pending",
		});
		s.failUserUpdate = false;
		expect((await approve("rReseller")).status).toBe(200);
		expect(wallet("tunde").available).toBe(15_000);
	});

	it("is still approved when the customer cannot be notified", async () => {
		s.failNotification = true;
		const r = await approve("rReseller");
		expect(r.status).toBe(200);
		expect(wallet("tunde").available).toBe(15_000);
		expect(s.users.tunde.privilege).toBe("reseller");
	});
});

describe("declining a request", () => {
	it("marks it declined with the reason and tells the customer, without charging", async () => {
		const r = await decline("rReseller", "Not yet");
		expect(r).toMatchObject({
			status: 200,
			body: { msg: "Bello upgrading request to reseller declined" },
		});
		expect(request("rReseller")).toMatchObject({
			status: true,
			statusText: "declined",
			reason: "Not yet",
		});
		expect(wallet("tunde").available).toBe(20_000);
		expect(s.notifications[0].message).toBe(
			"Your request to be a reseller has been declined.\n Reason: Not yet"
		);
	});

	it("cannot overwrite an approval that took the fee, nor be approved afterwards", async () => {
		await approve("rReseller");
		const late = await decline("rReseller");
		expect(error(late).msg).toBe("Request data already responded to");
		expect(request("rReseller").statusText).toBe("approved");

		await decline("rTop");
		const after = await approve("rTop");
		expect(error(after).msg).toBe("Request data already responded to");
		expect(wallet("tunde").available).toBe(15_000);
		expect(s.users.tunde.privilege).toBe("reseller");
	});

	it("an approval and a decline at the same moment give one answer", async () => {
		const [a, b] = await Promise.all([
			approve("rReseller"),
			decline("rReseller"),
		]);
		expect([a.status, b.status].sort()).toEqual([200, 404]);
		const fee = request("rReseller").statusText === "approved" ? 5000 : 0;
		expect(wallet("tunde").available).toBe(20_000 - fee);
	});
});

describe("completing an airtime-to-cash conversion", () => {
	it("credits the wallet with the amount to pay out, records it with the balances that resulted, and marks it delivered", async () => {
		const r = await complete("cWallet");
		expect(r).toMatchObject({
			status: 200,
			body: {
				msg: "Conversion marked completed and user wallet credited with NGN 250.00",
			},
		});
		expect(wallet("tunde").available).toBe(20_250);
		expect(conversion("cWallet")).toMatchObject({
			status: true,
			statusText: "delivered",
		});
		expect(s.histories).toHaveLength(1);
		expect(s.histories[0]).toMatchObject({
			user: "tunde",
			type: "credit",
			amount: 250,
			prevBalance: 20_000,
			balance: 20_250,
			case: "manual",
			description: "Airtime to cash wallet funding by the agent",
		});
	});

	it("pays a bank customer nothing into the wallet, only marking it delivered", async () => {
		const r = await complete("cBank");
		expect(r.body.msg).toBe("Conversion marked completed");
		expect(wallet("tunde").available).toBe(20_000);
		expect(s.histories).toHaveLength(0);
		expect(conversion("cBank")).toMatchObject({ status: true });
	});

	it("works the amount out from the network's percentage when none was stored", async () => {
		conversion("cWallet").returnAmount = 0;
		await complete("cWallet");
		expect(wallet("tunde").available).toBe(20_800);
		conversion("cBank").credit_mode = "wallet";
		conversion("cBank").returnAmount = 0;
		s.routes = [];
		const r = await complete("cBank");
		expect(r.status).toBe(400);
		expect(error(r).param).toBe("amount");
		expect(wallet("tunde").available).toBe(20_800);
		expect(conversion("cBank")).toMatchObject({ status: false });
	});

	it("credits once when it is completed twice at the same moment", async () => {
		const [a, b] = await Promise.all([
			complete("cWallet"),
			complete("cWallet"),
		]);
		expect([a.status, b.status].sort()).toEqual([200, 400]);
		expect(wallet("tunde").available).toBe(20_250);
		expect(s.histories).toHaveLength(1);
		expect(error(await complete("cWallet")).msg).toBe(
			"Conversion already completed"
		);
		expect(wallet("tunde").available).toBe(20_250);
	});

	it("takes the credit back and reopens the conversion when it cannot be recorded", async () => {
		s.failHistory = true;
		const r = await complete("cWallet");
		expect(r.status).toBe(500);
		expect(wallet("tunde").available).toBe(20_000);
		expect(conversion("cWallet")).toMatchObject({
			status: false,
			statusText: "pending",
		});
		expect(s.histories).toHaveLength(0);
		s.failHistory = false;
		expect((await complete("cWallet")).status).toBe(200);
		expect(wallet("tunde").available).toBe(20_250);
	});

	it("refuses an unknown conversion, a customer without a wallet and the test domain", async () => {
		expect(error(await complete("nothere")).msg).toBe("Updated data not found");
		delete s.wallets.tunde;
		const r = await complete("cWallet");
		expect(error(r).msg).toBe("User wallet not found");
		expect(conversion("cWallet")).toMatchObject({ status: false });
		expect((await complete("cWallet", "test")).status).toBe(400);
	});
});

describe("asking to become a reseller or top user", () => {
	beforeEach(() => {
		s.requests = [];
		s.users.bola = {
			_id: "bola",
			firstName: "Bola",
			lastName: "Ade",
			privilege: "user",
		};
		s.wallets.bola = { user: "bola", available: 20_000 };
		s.usecase = [
			{
				resellerUpgrade: "enable",
				resellerUpgradeFee: 5000,
				topuserUpgrade: "enable",
				topuserUpgradeFee: 12_000,
			},
		];
	});

	it("is recorded for that person and the agents are told", async () => {
		const r = await ask("tunde", "reseller");
		expect(r).toMatchObject({
			status: 201,
			body: { msg: "Request to be a reseller submitted for processing" },
		});
		expect(s.requests).toHaveLength(1);
		expect(s.requests[0]).toMatchObject({
			user: "tunde",
			privilege: "reseller",
		});
		expect(s.notifications[0]).toMatchObject({
			recipients: ["ada"],
			priority: true,
		});
	});

	it("one person's waiting request does not stop another person asking (it used to block everyone)", async () => {
		await ask("tunde", "reseller");
		const other = await ask("bola", "reseller");
		expect(other.status).toBe(201);
		expect(s.requests.map(r => r.user)).toEqual(["tunde", "bola"]);
	});

	it("the same person cannot ask twice for the same thing while waiting, but can ask for the other", async () => {
		await ask("tunde", "reseller");
		const again = await ask("tunde", "reseller", "another name");
		expect(again.status).toBe(400);
		expect(error(again).param).toBe("request");
		expect((await ask("tunde", "topuser")).status).toBe(201);
		expect(s.requests).toHaveLength(2);
	});
});
