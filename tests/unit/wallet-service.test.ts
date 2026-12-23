import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";
import { emulateUnitOfWork } from "./helpers/unit-of-work";

/**
 * The wallet module's money-moving handlers (src/server/modules/wallet/wallet.service.ts), driven through the
 * controller and judged by FINAL STATE: in-memory repositories (a guarded take, add, sweep),
 * and the histories and pending records written. No database.
 */
const s = vi.hoisted(() => ({
	wallets: {} as Record<string, any>,
	users: {} as Record<string, any>,
	histories: [] as any[],
	pendings: [] as any[],
	bonuses: [] as any[],
	usecase: [] as any[],
	failSave: "" as "" | "history" | "pending" | "bonus",
	failHistoryAt: 0,
	historySaves: 0,
	seq: 0,
}));
// what a failed unit of work puts back (there is no database here)
emulateUnitOfWork(s, ["wallets", "histories", "pendings", "bonuses"]);

const matches = (doc: any, filter: any) =>
	Object.entries(filter).every(([k, cond]: [string, any]) => {
		const value = k.split(".").reduce((o, part) => o?.[part], doc);
		return String(value) === String(cond);
	});
// a record that cannot be saved when the test says so (`failSave`), counting the histories for `failHistoryAt`
const failing = (kind: "history" | "pending" | "bonus") => () => {
	if (kind === "history") s.historySaves += 1;
	if (
		s.failSave === kind &&
		(kind !== "history" || s.historySaves === s.failHistoryAt)
	)
		throw new Error(`${kind} save failed`);
};

// the wrong-PIN count is kept in PostgreSQL: here it is kept in memory
vi.mock("@/server/repositories/rate-limit.repository", async () => ({
	rateLimitRepository: (
		await import("@/server/lib/secret-gate")
	).memoryCounters(),
}));
vi.mock("@/server/repositories/wallet.repository", async importOriginal => {
	const { fakeWalletRepository } = await import("./helpers/repository-fakes");
	return {
		...(await importOriginal<object>()),
		walletRepository: fakeWalletRepository(
			(userId: unknown) => s.wallets[String(userId)],
			{
				findByWalletId: async (id: string) => {
					const wallet = Object.values(s.wallets).find(w => w.wallet_id === id);
					return wallet ? { ...wallet } : null;
				},
			}
		),
	};
});
vi.mock("@/server/repositories/wallet-history.repository", async () => {
	const { fakeRecords } = await import("./helpers/repository-fakes");
	return {
		walletHistoryRepository: {
			...fakeRecords(() => s.histories, {
				prefix: "h",
				next: () => ++s.seq,
				beforeSave: failing("history"),
				replace: list => (s.histories = list),
			}),
			findByIds: async (ids: unknown[]) =>
				s.histories.filter(h => (ids ?? []).map(String).includes(h._id)),
			findByData: async (key: string, value: unknown) =>
				s.histories.find(h => h.data?.[key] === value) ?? null,
		},
	};
});
vi.mock("@/server/repositories/pending-history.repository", async () => {
	const { fakeRecords } = await import("./helpers/repository-fakes");
	const records = fakeRecords(() => s.pendings, {
		prefix: "p",
		next: () => ++s.seq,
		beforeSave: failing("pending"),
	});
	return {
		isDuplicateFundingKey: () => false,
		pendingHistoryRepository: {
			...records,
			// the decision is claimed only while nobody has made it
			decide: async (id: string, action: string) => {
				const held = s.pendings.find(p => p._id === id);
				if (!held || ["approved", "declined"].includes(held.action))
					return null;
				const before = { ...held };
				held.action = action;
				return before;
			},
			findDetailed: records.findById,
		},
	};
});
vi.mock("@/server/repositories/bonus.repository", async () => {
	const { fakeRecords } = await import("./helpers/repository-fakes");
	return {
		bonusRepository: {
			create: fakeRecords(() => s.bonuses, {
				prefix: "b",
				next: () => ++s.seq,
				beforeSave: failing("bonus"),
			}).create,
		},
	};
});
vi.mock("@/server/repositories/user.repository", () => ({
	userRepository: {
		findById: async (id: string) => s.users[id] ?? null,
		findByEmail: async (email: string) =>
			Object.values(s.users).find(u => matches(u, { email })) ?? null,
		findByTelephone: async (telephone: string) =>
			Object.values(s.users).find(u => matches(u, { telephone })) ?? null,
		findByPrivilege: async (privilege?: string) =>
			Object.values(s.users).filter(
				u => !privilege || u.privilege === privilege
			),
	},
}));
vi.mock("@/server/repositories/config.repository", () => ({
	configRepository: {
		useCase: async () => s.usecase?.[0],
		useCases: async () => s.usecase,
	},
}));
vi.mock("@/server/middleware/auth", () => ({
	isValidObjectId: (id: string) => /^[a-z0-9]+$/i.test(String(id)),
}));
vi.mock("bcryptjs", () => ({
	default: { compare: async (pin: string, hash: string) => pin === hash },
}));
vi.stubEnv("AGENT_ACCOUNT_NAME", "DataArena");

type Over = {
	as?: string;
	userDomain?: string;
	userAuth?: string;
	params?: object;
	query?: object;
};
const call = async (handler: string, body: object = {}, over: Over = {}) => {
	const controller: Record<string, any> =
		await import("@/server/modules/wallet/wallet.controller");
	const res = new ApiResponse();
	await controller[handler](
		{
			body,
			params: over.params ?? {},
			query: over.query ?? {},
			user: s.users[over.as ?? "ada"],
			userAuth: over.userAuth ?? "web",
			userDomain: over.userDomain ?? "live",
			deviceInfo: {},
			header: () => "token",
		} as unknown as ApiRequest,
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};
const error = (r: { body: any }) => r.body?.error?.[0];
const wallet = (id: string) => s.wallets[id];

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, "log").mockImplementation(() => {});
	const person = (
		id: string,
		firstName: string,
		privilege: string,
		balances: object
	) => {
		s.users[id] = {
			_id: id,
			firstName,
			lastName: "Test",
			privilege,
			email: `${id}@x.test`,
			telephone: `0800${id}`,
		};
		s.wallets[id] = {
			user: id,
			wallet_id: `W-${id}`,
			available: 0,
			bonus: 0,
			commission: 0,
			referral: 0,
			test_available: 0,
			test_bonus: 0,
			...balances,
		};
	};
	s.users = {};
	s.wallets = {};
	person("ada", "Ada", "agent", { available: 50_000 });
	person("tunde", "Tunde", "user", {
		available: 1_000,
		bonus: 500,
		commission: 70,
	});
	person("bola", "Bola", "user", { available: 200 });
	s.histories = [];
	s.pendings = [];
	s.bonuses = [];
	s.failSave = "";
	s.failHistoryAt = 0;
	s.historySaves = 0;
	s.seq = 0;
	s.usecase = [
		{
			transferFund: "enable",
			autoFund: "enable",
			cardFundingMini: 100,
			cardFundingMax: 100_000,
		},
	];
});

describe("moving a bonus, commission or referral into the spendable balance", () => {
	it("moves all of it in one step and writes both histories with the balances that resulted", async () => {
		const r = await call("moveBonus", {}, { as: "tunde" });
		expect(r).toMatchObject({
			status: 200,
			body: { msg: "Bonus moved successfully" },
		});
		expect(wallet("tunde")).toMatchObject({ available: 1_500, bonus: 0 });
		expect(
			s.histories.map(h => [
				h.title,
				h.type,
				h.amount,
				h.prevBalance,
				h.balance,
			])
		).toEqual([
			["bonus", "debit", 500, 500, 0],
			["wallet", "credit", 500, 1_000, 1_500],
		]);
		expect(s.histories[0].item_id).toMatch(/^DATAARENA\|WH\|B\|01\|/);

		expect((await call("moveCommission", {}, { as: "tunde" })).body.msg).toBe(
			"Commission moved successfully"
		);
		expect(wallet("tunde")).toMatchObject({ available: 1_570, commission: 0 });
	});

	it("refuses when there is nothing to move, and on the test domain", async () => {
		const none = await call("moveReferral", {}, { as: "tunde" });
		expect(error(none).msg).toBe("You do not have any referral available");
		const test = await call(
			"moveBonus",
			{},
			{ as: "tunde", userDomain: "test" }
		);
		expect(error(test)).toMatchObject({ param: "domain" });
		expect(wallet("tunde")).toMatchObject({ available: 1_000, bonus: 500 });
	});

	it("puts the money back where it was when the history cannot be written", async () => {
		s.failSave = "history";
		s.failHistoryAt = 2;
		const r = await call("moveBonus", {}, { as: "tunde" });
		expect(r.status).toBe(500);
		expect(wallet("tunde")).toMatchObject({ available: 1_000, bonus: 500 });
		expect(s.histories).toHaveLength(0);
	});

	it("two requests at once move the bonus once", async () => {
		await Promise.all([
			call("moveBonus", {}, { as: "tunde" }),
			call("moveBonus", {}, { as: "tunde" }),
		]);
		expect(wallet("tunde")).toMatchObject({ available: 1_500, bonus: 0 });
	});
});

describe("the agent's bonus", () => {
	it("goes to one person, with a history that matches the balance", async () => {
		const r = await call("giveBonus", {
			amount: 250,
			user: "tunde",
			title: "Welcome bonus",
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("NGN 250.00 bonus given successfully");
		expect(wallet("tunde").bonus).toBe(750);
		expect(wallet("bola").bonus).toBe(0);
		expect(s.histories[0]).toMatchObject({
			user: "tunde",
			title: "bonus",
			usage: "Welcome bonus",
			prevBalance: 500,
			balance: 750,
			amount: 250,
		});
		expect(s.bonuses[0]).toMatchObject({ category: "single", amount: 250 });
	});

	it("goes to everyone of a privilege, or to everybody", async () => {
		await call("giveBonus", { amount: 100, category: "user" });
		expect([
			wallet("tunde").bonus,
			wallet("bola").bonus,
			wallet("ada").bonus,
		]).toEqual([600, 100, 0]);
		await call("giveBonus", { amount: 10 });
		expect([
			wallet("tunde").bonus,
			wallet("bola").bonus,
			wallet("ada").bonus,
		]).toEqual([610, 110, 10]);
	});

	it("refuses a non-positive amount, an unknown person and an unknown category", async () => {
		expect(error(await call("giveBonus", { amount: 0 }))).toMatchObject({
			param: "amount",
		});
		expect(
			(await call("giveBonus", { amount: 5, user: "nobody" })).status
		).toBe(404);
		expect(
			error(await call("giveBonus", { amount: 5, category: "vip" }))
		).toMatchObject({ param: "category" });
		expect(s.histories).toHaveLength(0);
	});

	it("is taken back from everyone when it cannot be recorded", async () => {
		s.failSave = "bonus";
		const r = await call("giveBonus", { amount: 100, category: "user" });
		expect(r.status).toBe(500);
		expect([wallet("tunde").bonus, wallet("bola").bonus]).toEqual([500, 0]);
		expect(s.histories).toHaveLength(0);
	});
});

describe("the agent's manual top-up and deduction", () => {
	it("credits the person found by e-mail, telephone or wallet ID", async () => {
		const r = await call("addWallet", {
			type: "email",
			user: "tunde@x.test",
			amount: "20000",
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Test Tunde wallet funded with NGN 20,000.00");
		expect(wallet("tunde").available).toBe(21_000);
		expect(s.histories[0]).toMatchObject({
			user: "tunde",
			type: "credit",
			case: "manual",
			amount: 20_000,
			prevBalance: 1_000,
			balance: 21_000,
		});
		expect(s.pendings[0]).toMatchObject({
			type: "manual",
			action: "approved",
			amount: 20_000,
			wallet: s.histories[0]._id,
		});
		await call("addWallet", { type: "wallet", user: "W-bola", amount: 50 });
		await call("addWallet", {
			type: "telephone",
			user: "0800bola",
			amount: 50,
		});
		expect(wallet("bola").available).toBe(300);
	});

	it("refuses an unknown person, an invalid ID type and a non-positive amount", async () => {
		expect(
			(await call("addWallet", { type: "email", user: "x@x", amount: 5 }))
				.status
		).toBe(404);
		expect(
			error(await call("addWallet", { type: "name", user: "x", amount: 5 }))
		).toMatchObject({ param: "type" });
		expect(
			error(
				await call("addWallet", {
					type: "email",
					user: "tunde@x.test",
					amount: 0,
				})
			)
		).toMatchObject({ param: "amount" });
		expect(wallet("tunde").available).toBe(1_000);
	});

	it("a top-up that cannot be recorded leaves the balance as it was (it used to be debited money it never got)", async () => {
		s.failSave = "pending";
		const r = await call("addWallet", {
			type: "email",
			user: "tunde@x.test",
			amount: 300,
		});
		expect(r.status).toBe(500);
		expect(wallet("tunde").available).toBe(1_000);
		expect(s.histories).toHaveLength(0);
	});

	it("the deduction takes the amount and records it", async () => {
		const r = await call("debitWallet", {
			type: "email",
			user: "tunde@x.test",
			amount: 400,
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Test Tunde wallet debitted with NGN 400.00");
		expect(r.body.data.user.email).toBe("tunde@x.test");
		expect(wallet("tunde").available).toBe(600);
		expect(s.histories[0]).toMatchObject({
			type: "debit",
			prevBalance: 1_000,
			balance: 600,
		});
		s.failSave = "history";
		s.failHistoryAt = 2;
		await call("debitWallet", {
			type: "email",
			user: "tunde@x.test",
			amount: 100,
		});
		expect(wallet("tunde").available).toBe(600);
	});
});

describe("a transfer between two people", () => {
	const send = (body: object = {}, over: Over = { as: "tunde" }) =>
		call(
			"transferFund",
			{ type: "email", user: "bola@x.test", amount: 300, ...body },
			over
		);

	it("moves the money now when the agent has auto-fund on", async () => {
		const r = await send();
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Test Bola wallet funded with NGN 300.00");
		expect(wallet("tunde").available).toBe(700);
		expect(wallet("bola").available).toBe(500);
		expect(
			s.histories.map(h => [
				h.user,
				h.type,
				h.prevBalance,
				h.balance,
				h.statusText,
			])
		).toEqual([
			["tunde", "debit", 1_000, 700, "funded"],
			["bola", "credit", 200, 500, "funded"],
		]);
		expect(s.pendings[0]).toMatchObject({
			type: "transfer",
			action: "approved",
		});
	});

	it("holds it for the agent when auto-fund is off: nothing moves yet", async () => {
		s.usecase[0].autoFund = "disable";
		const r = await send();
		expect(r.body.msg).toBe("Test Bola wallet pending with NGN 300.00");
		expect(wallet("tunde").available).toBe(1_000);
		expect(wallet("bola").available).toBe(200);
		expect(s.pendings[0]).toMatchObject({ action: "pending" });
		expect(s.histories.map(h => h.statusText)).toEqual(["pending", "pending"]);
	});

	it("refuses when switched off, to oneself, outside the limits, without the PIN, or for the whole balance", async () => {
		expect(error(await send({ user: "tunde@x.test" })).msg).toBe(
			"Request denied, you cannot transfer to yourself"
		);
		expect(error(await send({ amount: 50 }))).toMatchObject({
			param: "cardFundingMini",
		});
		expect(error(await send({ amount: 1_000 })).msg).toBe(
			"Insuffient wallet balance"
		);
		s.wallets.tunde.wallet_pin = "1234";
		expect(error(await send())).toMatchObject({ param: "wallet_pin" });
		expect((await send({ pin: "1234" })).status).toBe(200);
		s.usecase[0].transferFund = "disable";
		expect(error(await send({ pin: "1234" }))).toMatchObject({
			param: "transferFund",
		});
		expect(wallet("tunde").available).toBe(700);
	});

	it("two transfers at once cannot send more than the wallet holds", async () => {
		const results = await Promise.all([
			send({ amount: 600 }),
			send({ amount: 600 }),
		]);
		expect(results.map(r => r.status).sort()).toEqual([200, 400]);
		expect(wallet("tunde").available).toBe(400);
		expect(wallet("bola").available).toBe(800);
	});

	it("is undone on both sides when it cannot be recorded", async () => {
		s.failSave = "pending";
		const r = await send();
		expect(r.status).toBe(500);
		expect(wallet("tunde").available).toBe(1_000);
		expect(wallet("bola").available).toBe(200);
		expect(s.histories).toHaveLength(0);
	});
});

describe("the agent's decision on something held", () => {
	const hold = async () => {
		s.usecase[0].autoFund = "disable";
		await call(
			"transferFund",
			{ type: "email", user: "bola@x.test", amount: 300 },
			{ as: "tunde" }
		);
		return s.pendings[0]._id as string;
	};
	const decide = (id: string, decline = false) =>
		call(
			"updateManualApproval",
			{},
			{ params: { id }, query: decline ? { decline: "true" } : {} }
		);

	it("approving a held transfer moves the money and marks both histories funded", async () => {
		const id = await hold();
		const r = await decide(id);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"Pending transfer wallet history updated successfully"
		);
		expect(wallet("tunde").available).toBe(700);
		expect(wallet("bola").available).toBe(500);
		expect(s.histories.map(h => h.statusText)).toEqual(["funded", "funded"]);
		expect(s.pendings[0].action).toBe("approved");
		expect(error(await decide(id))).toMatchObject({ param: "action" });
		expect(wallet("bola").available).toBe(500);
	});

	it("declining it moves nothing", async () => {
		const id = await hold();
		expect((await decide(id, true)).status).toBe(200);
		expect(wallet("tunde").available).toBe(1_000);
		expect(wallet("bola").available).toBe(200);
		expect(s.histories.map(h => h.statusText)).toEqual([
			"rejected",
			"rejected",
		]);
		expect(s.pendings[0].action).toBe("declined");
	});

	it("two approvals at the same moment credit once", async () => {
		const id = await hold();
		const results = await Promise.all([decide(id), decide(id)]);
		expect(results.map(r => r.status).sort()).toEqual([200, 400]);
		expect(wallet("tunde").available).toBe(700);
		expect(wallet("bola").available).toBe(500);
	});

	it("is refused, and stays undecided, when the sender no longer has the money", async () => {
		const id = await hold();
		s.wallets.tunde.available = 100;
		const r = await decide(id);
		expect(error(r)).toMatchObject({ param: "available" });
		expect(error(r).msg).toContain("Test Tunde has insuffient wallet balance");
		expect(s.pendings[0].action).toBe("pending");
		expect(wallet("bola").available).toBe(200);
	});

	it("approving a held card funding credits the person; it cannot be declined", async () => {
		s.histories.push({
			_id: "hc",
			user: "bola",
			statusText: "pending",
			data: { reference: "REF-9" },
		});
		s.pendings.push({
			_id: "pc",
			user: "bola",
			amount: 5_000,
			type: "card",
			provider: "paystack",
			statusText: "successful",
			action: "pending",
			data: { reference: "REF-9" },
		});
		expect(error(await decide("pc", true))).toMatchObject({ param: "decline" });
		expect((await decide("pc")).status).toBe(200);
		expect(wallet("bola").available).toBe(5_200);
		expect(s.histories[0]).toMatchObject({
			status: true,
			statusText: "funded",
		});
	});
});
