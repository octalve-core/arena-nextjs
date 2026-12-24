import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";
import { emulateUnitOfWork } from "./helpers/unit-of-work";
import { hmacSha512 } from "@/server/lib/webhook";

/**
 * What the agent can do to transactions that moves money (src/server/modules/transactions/transactions.service.ts),
 * driven through the controller and judged by FINAL STATE: in-memory repositories that keep the promises the code
 * relies on (a guarded take, a claim that changes a transaction only while its guard holds and answers it as it was).
 * No database, no provider.
 */
const s = vi.hoisted(() => ({
	wallets: {} as Record<string, any>,
	users: {} as Record<string, any>,
	transactions: [] as any[],
	histories: [] as any[],
	pins: [] as any[],
	usecase: [] as any[],
	ownPlan: null as any,
	educationPlan: null as any,
	catalogue: {} as Record<string, any>,
	failHistoryAt: 0,
	historySaves: 0,
	seq: 0,
	axiosGet: vi.fn(),
}));
// what a failed unit of work puts back (there is no database here)
emulateUnitOfWork(s, ["wallets", "transactions", "histories", "pins"]);

const get = (doc: any, path: string) =>
	path.split(".").reduce((o, part) => o?.[part], doc);
// copies, as a real database hands out: a request must not see another request's later update
const copyOf = (doc: any) => (doc ? { ...doc } : null);
const byId = (store: () => any[], id: unknown) =>
	store().find(d => String(d._id) === String(id));

vi.mock("@/server/repositories/wallet.repository", async importOriginal => {
	const { fakeWalletRepository } = await import("./helpers/repository-fakes");
	return {
		...(await importOriginal<object>()),
		walletRepository: fakeWalletRepository(
			(userId: unknown) => s.wallets[String(userId)]
		),
	};
});
vi.mock("@/server/repositories/transaction.repository", async () => {
	const { fakeRecords } = await import("./helpers/repository-fakes");
	const records = fakeRecords(() => s.transactions, {
		prefix: "t",
		next: () => ++s.seq,
	});
	return {
		transactionRepository: {
			...records,
			findById: async (id: unknown) => copyOf(byId(() => s.transactions, id)),
			findForDisplay: async (id: unknown) =>
				copyOf(byId(() => s.transactions, id)),
			findByReference: async (reference: unknown) =>
				copyOf(s.transactions.find(t => t.reference === reference)),
			// the guard the real repository turns into its own condition (ClaimGuard); the record as it was is returned
			changeIf: async (id: unknown, guard: any, data: object) => {
				const doc = byId(() => s.transactions, id);
				if (!doc) return null;
				const holds =
					"resCode" in guard
						? get(doc, "properties.resData.code") === guard.resCode
						: "code" in guard
							? doc.code === guard.code
							: doc.code !== guard.codeIsNot;
				if (!holds) return null;
				const before = { ...doc };
				Object.assign(doc, data);
				return before;
			},
		},
	};
});
vi.mock("@/server/repositories/wallet-history.repository", async () => {
	const { fakeRecords } = await import("./helpers/repository-fakes");
	const records = fakeRecords(() => s.histories, {
		prefix: "h",
		next: () => ++s.seq,
		beforeSave: () => {
			s.historySaves += 1;
			if (s.historySaves === s.failHistoryAt)
				throw new Error("history save failed");
		},
		replace: list => (s.histories = list),
	});
	return {
		walletHistoryRepository: {
			...records,
			findForTransaction: async (transactionId: unknown) =>
				copyOf(
					s.histories.find(h => String(h.transaction) === String(transactionId))
				),
			removeForTransaction: async (transactionId: unknown) => {
				const found = s.histories.find(
					h => String(h.transaction) === String(transactionId)
				);
				if (found) await records.remove(found._id);
				return found ?? null;
			},
		},
	};
});
vi.mock("@/server/repositories/user.repository", () => ({
	userRepository: { findById: async (id: string) => s.users[id] ?? null },
}));
vi.mock("@/server/repositories/education.repository", () => ({
	educationRepository: {
		findPlan: async () => s.educationPlan,
		findUnsoldPins: async (planId: unknown) =>
			s.pins.filter(p => !p.isBought && String(p.type) === String(planId)),
		// the pins still unsold among these are given, in one step; answers how many
		markSold: async (pinIds: unknown[], userId: unknown) => {
			let sold = 0;
			for (const pin of s.pins)
				if (!pin.isBought && pinIds.map(String).includes(String(pin._id))) {
					Object.assign(pin, { isBought: true, boughtBy: userId });
					sold += 1;
				}
			return sold;
		},
	},
}));
vi.mock("@/server/repositories/config.repository", () => ({
	configRepository: {
		useCase: async () => s.usecase?.[0],
		useCases: async () => s.usecase,
	},
}));
vi.mock("@/server/repositories/data-plan.repository", () => ({
	dataPlanRepository: { findByNetworkAndPlan: async () => s.ownPlan },
}));
vi.mock("@/server/middleware/auth", () => ({
	isValidObjectId: (id: string) => /^[a-z0-9]+$/i.test(String(id)),
}));
vi.mock("axios", () => ({ default: { get: s.axiosGet } }));
vi.stubEnv("PROVIDER_API_KEY", "provider-key");

type Over = { as?: string; params?: object; userDomain?: string };
const call = async (
	handler: string,
	body: object = {},
	over: Over = {},
	extra: object = {}
) => {
	const controller: Record<string, any> =
		await import("@/server/modules/transactions/transactions.controller");
	const res = new ApiResponse();
	await controller[handler](
		{
			body,
			params: over.params ?? {},
			query: {},
			user: s.users[over.as ?? "ada"],
			userAuth: "web",
			userDomain: over.userDomain ?? "live",
			deviceInfo: {},
			headers: {},
			...extra,
		} as unknown as ApiRequest,
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};
const error = (r: { body: any }) => r.body?.error?.[0];
const tunde = () => s.wallets.tunde;

const seedTransaction = (over: Record<string, any> = {}) => {
	const t = {
		_id: `seed${++s.seq}`,
		user: "tunde",
		type: "airtime",
		status: true,
		statusText: "success",
		code: 200,
		amount: 500,
		description: "MTN airtime purchase of NGN 500 for 0803",
		properties: { resData: { code: 200 } },
		...over,
	};
	s.transactions.push(t);
	s.histories.push({
		_id: `hist-${t._id}`,
		transaction: t._id,
		user: t.user,
		title: "wallet",
		usage: t.type,
		amount: t.amount,
		prevBalance: 0,
		balance: 0,
	});
	return t;
};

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
	s.wallets = { tunde: { user: "tunde", available: 10_000 } };
	s.transactions = [];
	s.histories = [];
	s.pins = [];
	s.failHistoryAt = 0;
	s.historySaves = 0;
	s.seq = 0;
	s.usecase = [{ airtimeMini: 50, airtimeMax: 5_000 }];
	s.ownPlan = { price: 300, reseller_price: 280, topuser_price: 270 };
	s.educationPlan = {
		_id: "plan1",
		type: "WAEC",
		price: "3500",
		enabler: "enable",
	};
	s.catalogue = {
		"/api/v1/get/networks": { message: "MTN, GLO, AIRTEL" },
		"/api/v1/get/data/plans": [
			{
				name: "MTN_SME",
				network: "MTN",
				planId: 1,
				price: 130,
				validity: "30 days",
				allowance: "500MB",
			},
		],
		"/api/v1/fetch/packages": [
			[{ name: "DStv Padi", code: "DSTV-1", price: 2_950 }],
		],
		"/api/v1/disco/types": ["ikeja-electric", "eko-electric"],
	};
	s.axiosGet.mockImplementation(async (path: string) => ({
		data: s.catalogue[path],
	}));
});

describe("recording a purchase that happened outside the app", () => {
	const add = (body: object, over?: Over) =>
		call(
			"addUserTransaction",
			{ user: "tunde", reference: "EXT-1", ...body },
			over
		);

	it("airtime: charges the person, writes the transaction and history marked as the agent's entry", async () => {
		const r = await add({
			category: "airtime",
			network: "MTN",
			phone: "08031112222",
			amount: 500,
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"Airtime purchase NGN 500.00 for 08031112222 successful"
		);
		expect(tunde().available).toBe(9_500);
		expect(s.transactions[0]).toMatchObject({
			type: "airtime",
			user: "tunde",
			amount: 500,
			reference: "EXT-1",
			statusText: "success",
			case: "manual",
			prevBalance: 10_000,
			balance: 9_500,
			description:
				"MTN airtime purchase of NGN 500 for 08031112222 agent input",
		});
		expect(s.transactions[0].properties.resData).toMatchObject({
			code: 200,
			reference: "EXT-1",
		});
		expect(s.transactions[0].item_id).toMatch(/^TN\|A\|01\|/);
		expect(s.histories[0]).toMatchObject({
			transaction: s.transactions[0]._id,
			usage: "airtime",
			amount: 500,
			prevBalance: 10_000,
			balance: 9_500,
			case: "manual",
		});
	});

	it("data: the price follows the person's privilege, and the agent's profit is recorded", async () => {
		const body = { category: "data", network: "MTN", planId: 1, phone: "0803" };
		await add(body);
		expect(tunde().available).toBe(9_700);
		expect(s.transactions[0]).toMatchObject({ amount: 300, profit: 170 });
		s.users.tunde.privilege = "reseller";
		const r = await add(body);
		expect(r.body.msg).toBe(
			"MTN Data purchase NGN 280.00 for 0803 | 30 days | 500MB successful"
		);
		expect(tunde().available).toBe(9_700 - 280);
	});

	it("cables: a package takes the catalogue price; STARTIMES takes the amount named", async () => {
		const r = await add({
			category: "cables",
			type: "DSTV",
			smartCardNo: "7012345678",
			productsCode: "DSTV-1",
			packagename: "DStv Padi",
			amount: 1,
		});
		expect(r.body.msg).toBe(
			"Cables purchase NGN 2,950.00 of DStv Padi to 7012345678 successful"
		);
		expect(tunde().available).toBe(7_050);
		await add({
			category: "cables",
			type: "STARTIMES",
			smartCardNo: "0211",
			amount: 1_900,
		});
		expect(tunde().available).toBe(5_150);
		expect(s.histories.map(h => h.description)).toEqual([
			"DStv Padi agent input",
			"undefined agent input",
		]);
	});

	it("electricity: keeps the token and units the agent typed in", async () => {
		const r = await add({
			category: "electricity",
			type: "PREPAID",
			disco: "ikeja-electric",
			phoneNumber: "0803",
			meterNo: "45012345678",
			amount: 2_000,
			token: "4821-9937",
			unit: "24.5kWh",
		});
		expect(r.status).toBe(200);
		expect(tunde().available).toBe(8_000);
		expect(s.transactions[0].properties.resData).toMatchObject({
			token: "4821-9937",
			unit: "24.5kWh",
		});
	});

	describe("education PINs", () => {
		beforeEach(() => {
			s.pins = ["p1", "p2", "p3"].map(id => ({
				_id: id,
				type: "plan1",
				pin: `PIN-${id}`,
				isBought: false,
			}));
		});
		const education = (n: number) =>
			add({ category: "education", type: "plan1", numberOfPin: n });

		it("hands over PINs from the stock, charges for them, and they are not given out again", async () => {
			const r = await education(2);
			expect(r.status).toBe(200);
			expect(r.body.msg).toBe(
				"Education purchase NGN 3,500.00 for 2 pin(s) successful"
			);
			expect(tunde().available).toBe(3_000);
			expect(s.transactions[0].properties.pin).toEqual(["PIN-p1", "PIN-p2"]);
			expect(s.pins.map(p => [p._id, p.isBought])).toEqual([
				["p1", true],
				["p2", true],
				["p3", false],
			]);
			expect(s.pins[0].boughtBy).toBe("tunde");
			// only one PIN left in stock now
			const again = await education(2);
			expect(error(again)).toMatchObject({
				param: "numberOfPin",
				msg: "Insuffient exam pin: 1 available",
			});
			expect(tunde().available).toBe(3_000);
		});

		it("charges the person's own price, not the one of the agent entering it (ISS-0029)", async () => {
			s.educationPlan = {
				...s.educationPlan,
				resellerPrice: "3300",
				topuserPrice: "3200",
			};
			const charged = async (privilege: string) => {
				s.users.tunde.privilege = privilege;
				const before = tunde().available;
				expect((await education(1)).status).toBe(200);
				return before - tunde().available;
			};
			expect(await charged("reseller")).toBe(3_300);
			expect(await charged("topuser")).toBe(3_200);
			expect(await charged("user")).toBe(3_500);
		});

		it("falls back to the plain price when the agent set none for that privilege", async () => {
			s.educationPlan = { ...s.educationPlan, resellerPrice: "" };
			s.users.tunde.privilege = "reseller";
			expect((await education(1)).status).toBe(200);
			expect(tunde().available).toBe(6_500);
		});

		it("two requests at once for the same PINs: one gets them", async () => {
			const results = await Promise.all([education(2), education(2)]);
			expect(results.map(r => r.status).sort()).toEqual([200, 400]);
			expect(s.pins.filter(p => p.isBought)).toHaveLength(2);
			expect(tunde().available).toBe(3_000);
		});

		it("is undone, PINs back in stock, when the records cannot be written", async () => {
			s.failHistoryAt = 1;
			const r = await education(2);
			expect(r.status).toBe(500);
			expect(tunde().available).toBe(10_000);
			expect(s.pins.every(p => !p.isBought)).toBe(true);
			expect(s.pins[0].boughtBy).toBeUndefined();
			expect(s.transactions).toHaveLength(0);
		});

		it("refuses an unknown or disabled plan and a non-positive number", async () => {
			expect(error(await education(0))).toMatchObject({ param: "numberOfPin" });
			s.educationPlan = { ...s.educationPlan, enabler: "disable" };
			expect(error(await education(1))).toMatchObject({ param: "education" });
			s.educationPlan = null;
			expect(error(await education(1)).msg).toBe("Education Plan not found");
		});
	});

	it("refuses what is not valid, and charges nothing", async () => {
		expect(error(await add({ category: "bills" }))).toMatchObject({
			param: "category",
		});
		expect(
			error(
				await call("addUserTransaction", {
					category: "airtime",
					user: "no body",
				})
			).msg
		).toBe("User not valid");
		expect(
			error(
				await call("addUserTransaction", { category: "airtime", user: "ghost" })
			).msg
		).toBe("User not found");
		const r = await add({ category: "airtime" });
		expect(r.body.error.map((e: any) => e.msg)).toEqual([
			"Network required",
			"Phone number required",
			"Amount required",
		]);
		expect(
			error(
				await add({
					category: "airtime",
					network: "XYZ",
					phone: "1",
					amount: 100,
				})
			).msg
		).toBe("Network Plan not found");
		expect(
			error(
				await add({
					category: "airtime",
					network: "MTN",
					phone: "1",
					amount: 10,
				})
			)
		).toMatchObject({ param: "airtimeMini" });
		expect(
			error(
				await add({ category: "data", network: "MTN", planId: 9, phone: "1" })
			).msg
		).toBe("Data Plan not found(1)");
		expect(
			error(
				await add({
					category: "electricity",
					type: "PREPAID",
					disco: "nowhere",
					phoneNumber: "1",
					meterNo: "1",
					amount: 1,
					token: "t",
					unit: "u",
				})
			).msg
		).toBe("Electricity Plan not found");
		expect(tunde().available).toBe(10_000);
		expect(s.transactions).toHaveLength(0);
	});

	it("is undone when the history cannot be written (the legacy rollback charged the person a second time)", async () => {
		s.failHistoryAt = 1;
		const r = await add({
			category: "airtime",
			network: "MTN",
			phone: "08031112222",
			amount: 500,
		});
		expect(r.status).toBe(500);
		expect(tunde().available).toBe(10_000);
		expect(s.transactions).toHaveLength(0);
		expect(s.histories).toHaveLength(0);
	});

	it("is not refused when the wallet holds less: it is a record of something already delivered", async () => {
		s.wallets.tunde.available = 100;
		const r = await add({
			category: "airtime",
			network: "MTN",
			phone: "1",
			amount: 500,
		});
		expect(r.status).toBe(200);
		expect(tunde().available).toBe(-400);
	});
});

describe("deleting a transaction", () => {
	const del = (id: string, as = "ada") =>
		call("deleteTransaction", {}, { as, params: { id } });

	it("gives the money back when it was charged but never delivered, and records the reversal", async () => {
		const t = seedTransaction({ properties: null });
		const r = await del(t._id);
		expect(r.status).toBe(200);
		expect(tunde().available).toBe(10_500);
		expect(s.transactions).toHaveLength(0);
		expect(s.histories).toHaveLength(1);
		expect(s.histories[0]).toMatchObject({
			user: "tunde",
			type: "credit",
			amount: 500,
			prevBalance: 10_000,
			balance: 10_500,
			description: `Reversal ${t.description}`,
			case: "manual",
		});
		expect(s.histories[0].item_id).toMatch(/^WH\|R\|01\|/);
	});

	it("a pending one (code 400) is refunded too; a failed one is simply removed", async () => {
		const pending = seedTransaction({ properties: { resData: { code: 400 } } });
		await del(pending._id);
		expect(tunde().available).toBe(10_500);
		const failed = seedTransaction({
			status: false,
			code: 300,
			properties: { resData: { code: 300 } },
		});
		await del(failed._id);
		expect(tunde().available).toBe(10_500);
		expect(s.transactions).toHaveLength(0);
	});

	it("a delivered transaction cannot be deleted, and a customer cannot delete somebody else's (ISS-0047)", async () => {
		const done = seedTransaction();
		expect(error(await del(done._id))).toMatchObject({ param: "status" });
		// somebody else's is answered exactly like one that does not exist (it used to be the other way round:
		// a customer was refused their OWN and allowed anyone else's)
		const theirs = seedTransaction({
			user: "bola",
			status: false,
			code: 300,
			properties: { resData: { code: 300 } },
		});
		expect(error(await del(theirs._id, "tunde")).msg).toBe(
			"Transaction not found"
		);
		expect(
			(
				await call(
					"deleteTransaction",
					{},
					{ params: { id: "x" }, userDomain: "test" }
				)
			).status
		).toBe(400);
		expect(s.transactions).toHaveLength(2);
		expect(tunde().available).toBe(10_000);
	});

	it("two deletes at the same moment refund once", async () => {
		const t = seedTransaction({ properties: null });
		const results = await Promise.all([del(t._id), del(t._id)]);
		expect(results.map(r => r.status).sort()).toEqual([200, 404]);
		expect(tunde().available).toBe(10_500);
	});

	it("puts the transaction back, and takes the refund back, when the reversal cannot be written", async () => {
		const t = seedTransaction({ properties: null });
		s.failHistoryAt = 1;
		const r = await del(t._id);
		expect(r.status).toBe(500);
		expect(tunde().available).toBe(10_000);
		expect(s.transactions.map(x => x._id)).toEqual([t._id]);
		expect(s.histories.map(h => h.transaction)).toEqual([t._id]);
	});

	it("bulk delete: keeps delivered ones, refunds charged ones for the agent too, ignores other people's", async () => {
		s.users.bola = { _id: "bola", privilege: "user" };
		s.wallets.bola = { user: "bola", available: 0 };
		const delivered = seedTransaction();
		const charged = seedTransaction({ properties: null });
		const failed = seedTransaction({
			status: false,
			code: 300,
			properties: { resData: { code: 300 } },
		});
		const theirs = seedTransaction({ user: "bola", properties: null });
		const r = await call(
			"deleteMultipleTransaction",
			{
				id: [delivered._id, charged._id, failed._id, theirs._id, "not-an-id!"],
			},
			{ as: "tunde" }
		);
		expect(r.status).toBe(200);
		expect(s.transactions.map(t => t._id).sort()).toEqual(
			[delivered._id, theirs._id].sort()
		);
		expect(tunde().available).toBe(10_500);
		expect(s.wallets.bola.available).toBe(0);
		// the agent clearing the same kind of rows refunds as well (before, only a non-agent's bulk delete did)
		const again = seedTransaction({ properties: null });
		await call("deleteMultipleTransaction", { id: [again._id] });
		expect(tunde().available).toBe(11_000);
	});
});

describe("confirming a pending transaction", () => {
	const pending = () =>
		seedTransaction({
			status: false,
			statusText: "pending",
			code: 400,
			properties: { resData: { code: 400 } },
		});
	const confirm = (id: string) =>
		call("successTransaction", {}, { params: { id } });

	it("makes it successful and charges the person for it", async () => {
		const t = pending();
		const r = await confirm(t._id);
		expect(r.status).toBe(200);
		expect(tunde().available).toBe(9_500);
		expect(s.transactions[0]).toMatchObject({
			status: true,
			statusText: "successful",
			code: 200,
			case: "manual",
			prevBalance: 10_000,
			balance: 9_500,
		});
		expect(s.transactions[0].properties.resData.code).toBe(200);
		expect(s.histories[0]).toMatchObject({
			prevBalance: 10_000,
			balance: 9_500,
			case: "manual",
		});
	});

	it("confirming twice at the same moment charges once", async () => {
		const t = pending();
		const results = await Promise.all([confirm(t._id), confirm(t._id)]);
		expect(results.map(r => r.status).sort()).toEqual([200, 404]);
		expect(tunde().available).toBe(9_500);
		expect(error(await confirm(t._id))).toMatchObject({ param: "status" });
		expect(tunde().available).toBe(9_500);
	});

	it("refuses one that is not pending", async () => {
		const done = seedTransaction();
		expect(error(await confirm(done._id)).msg).toBe(
			"Transaction was a successful transaction"
		);
		const failed = seedTransaction({
			status: false,
			code: 300,
			properties: { resData: { code: 300 } },
		});
		expect(error(await confirm(failed._id)).msg).toBe(
			"Transaction was not a pending transaction"
		);
		expect(tunde().available).toBe(10_000);
	});

	it("a pending purchase the person already paid for: confirming changes its state only, no second charge", async () => {
		const paid = seedTransaction({
			status: false,
			charged: true,
			code: 400,
			statusText: "pending",
			properties: { resData: { code: 400 } },
		});
		const r = await confirm(paid._id);
		expect(r.status).toBe(200);
		expect(tunde().available).toBe(10_000); // they paid when they bought it
		expect(s.transactions[0]).toMatchObject({
			status: true,
			charged: true,
			code: 200,
			case: "manual",
		});
		expect(s.transactions[0].properties.resData.code).toBe(200);
		expect(error(await confirm(paid._id))).toMatchObject({ param: "status" });
		expect(tunde().available).toBe(10_000);
	});

	it("older pending purchases (no charged flag, status true) count as paid for", async () => {
		const old = seedTransaction({
			status: true,
			code: 400,
			properties: { resData: { code: 400 } },
		});
		await confirm(old._id);
		expect(tunde().available).toBe(10_000);
		expect(s.transactions[0]).toMatchObject({ status: true, code: 200 });
	});

	it("bulk confirmation: charges a refunded one, leaves a paid one's money alone, ignores the rest", async () => {
		const refunded = pending(); // refused with "retry later": the person was refunded
		const paid = seedTransaction({
			status: false,
			charged: true,
			code: 400,
			properties: { resData: { code: 400 } },
		});
		const done = seedTransaction();
		await call("successMultipleTransaction", {
			id: [refunded._id, paid._id, done._id],
		});
		expect(tunde().available).toBe(9_500); // only the refunded one is charged
		expect(s.transactions.find(t => t._id === paid._id)).toMatchObject({
			status: true,
			code: 200,
		});
		expect(s.transactions.find(t => t._id === done._id).code).toBe(200);
	});
});

describe("failing a pending transaction", () => {
	const paidPending = () =>
		seedTransaction({
			status: false,
			charged: true,
			code: 400,
			statusText: "pending",
			properties: { resData: { code: 400 } },
		});
	const fail = (id: string) => call("failTransaction", {}, { params: { id } });

	it("gives a person who had paid their money back, once however many times it is pressed", async () => {
		const t = paidPending();
		const results = await Promise.all([fail(t._id), fail(t._id)]);
		expect(results.map(r => r.status).sort()).toEqual([200, 404]);
		expect(tunde().available).toBe(10_500);
		expect(s.transactions[0]).toMatchObject({
			status: false,
			charged: false,
			code: 300,
			statusText: "failed",
			case: "manual",
		});
		expect(s.transactions[0].properties.resData.code).toBe(300);
		expect(s.histories[0]).toMatchObject({ type: "credit", balance: 10_500 });
		await fail(t._id);
		expect(tunde().available).toBe(10_500);
	});

	it("moves no money for one that was already refunded (the provider said retry later)", async () => {
		const t = seedTransaction({
			status: false,
			charged: false,
			code: 400,
			properties: { resData: { code: 400 } },
		});
		expect((await fail(t._id)).status).toBe(200);
		expect(tunde().available).toBe(10_000);
		expect(s.transactions[0]).toMatchObject({ code: 300, charged: false });
	});

	it("older pending purchases (status true, no flag) are refunded as paid ones", async () => {
		const t = seedTransaction({
			status: true,
			code: 400,
			properties: { resData: { code: 400 } },
		});
		await fail(t._id);
		expect(tunde().available).toBe(10_500);
		expect(s.transactions[0]).toMatchObject({ status: false, charged: false });
	});

	it("refuses one that is not pending", async () => {
		const done = seedTransaction();
		expect(error(await fail(done._id)).msg).toBe(
			"Transaction was not a pending transaction"
		);
		expect(tunde().available).toBe(10_000);
	});

	it("is put back, with nothing refunded, when the person's wallet cannot be found", async () => {
		const t = paidPending();
		s.wallets = {};
		const r = await fail(t._id);
		expect(r.status).toBe(404);
		expect(s.transactions[0]).toMatchObject({
			status: false,
			charged: true,
			code: 400,
		});
	});

	it("bulk fail refunds the ones that had been paid and skips the rest", async () => {
		const a = paidPending();
		const done = seedTransaction();
		await call("failedMultipleTransaction", { id: [a._id, done._id] });
		expect(tunde().available).toBe(10_500);
		expect(s.transactions.find(t => t._id === done._id).code).toBe(200);
		expect(s.transactions.find(t => t._id === a._id).code).toBe(300);
	});

	it("deleting a pending purchase the person paid for refunds it (it is not 'successful')", async () => {
		const t = paidPending();
		const r = await call("deleteTransaction", {}, { params: { id: t._id } });
		expect(r.status).toBe(200);
		expect(tunde().available).toBe(10_500);
		const refunded = seedTransaction({
			status: false,
			charged: false,
			code: 400,
			properties: { resData: { code: 400 } },
		});
		await call("deleteTransaction", {}, { params: { id: refunded._id } });
		expect(tunde().available).toBe(10_500); // already refunded: nothing more
	});
});

describe("the provider's late status change (webhook)", () => {
	const send = (data: Record<string, any>, signed = true) => {
		const raw = JSON.stringify(data);
		return call(
			"manageTransactionWebhook",
			data,
			{},
			{
				rawBody: raw,
				headers: signed
					? { "x-webhook-signature": hmacSha512("provider-key", raw) }
					: {},
			}
		);
	};
	const delivered = () => seedTransaction({ reference: "REF-1" });

	it("rejects a callback that is not signed, and one for an unknown reference", async () => {
		delivered();
		expect((await send({ reference: "REF-1", code: 300 }, false)).status).toBe(
			400
		);
		expect(error(await send({ reference: "nope", code: 300 })).msg).toBe(
			"Transaction not found"
		);
		expect(tunde().available).toBe(10_000);
	});

	it("successful -> failed gives the money back once, however often it is delivered", async () => {
		const t = delivered();
		const body = {
			reference: "REF-1",
			code: 300,
			message: "reversed by provider",
		};
		const results = await Promise.all([send(body), send(body)]);
		expect(results.map(r => r.body.msg)).toEqual(["Viola", "Viola"]);
		expect(tunde().available).toBe(10_500);
		expect(s.transactions[0]).toMatchObject({
			code: 300,
			status: false,
			statusText: "reversed by provider",
			case: "webhook",
		});
		expect(s.histories.find(h => h.transaction === t._id)).toMatchObject({
			type: "credit",
			prevBalance: 10_000,
			balance: 10_500,
			case: "webhook",
		});
		await send(body);
		expect(tunde().available).toBe(10_500);
	});

	it("pending -> successful charges once and keeps the callback with the token, units and PIN together", async () => {
		seedTransaction({
			reference: "REF-2",
			status: false,
			code: 400,
			properties: { phone: "0803", resData: { code: 400 } },
		});
		const body = {
			reference: "REF-2",
			code: 200,
			message: "ok",
			token: "4821-9937",
			unit: "24.5kWh",
			data_pin: ["A-1"],
		};
		await Promise.all([send(body), send(body)]);
		expect(tunde().available).toBe(9_500);
		const t = s.transactions[0];
		expect(t).toMatchObject({ code: 200, status: true, case: "webhook" });
		expect(t.properties).toMatchObject({
			phone: "0803",
			token: "4821-9937",
			unit: "24.5kWh",
			data_pin: ["A-1"],
		});
		expect(t.properties.resData).toMatchObject({
			code: 200,
			token: "4821-9937",
		});
		expect(s.histories[0]).toMatchObject({
			type: "debit",
			prevBalance: 10_000,
			balance: 9_500,
		});
	});

	it("pending (already paid for) -> successful changes the state and charges nothing more", async () => {
		seedTransaction({
			reference: "REF-4",
			status: false,
			charged: true,
			code: 400,
			properties: { phone: "0803", resData: { code: 400 } },
		});
		const body = { reference: "REF-4", code: 200, message: "ok", token: "T-1" };
		await Promise.all([send(body), send(body)]);
		expect(tunde().available).toBe(10_000);
		expect(s.transactions[0]).toMatchObject({
			code: 200,
			status: true,
			charged: true,
		});
		expect(s.transactions[0].properties.token).toBe("T-1");
		expect(s.histories[0].type).toBeUndefined(); // the original debit stays as it was written
	});

	it("pending (already paid for) -> failed gives the money back once, however often it is delivered", async () => {
		seedTransaction({
			reference: "REF-5",
			status: false,
			charged: true,
			code: 400,
			properties: { resData: { code: 400 } },
		});
		const body = {
			reference: "REF-5",
			code: 300,
			message: "provider failed it",
		};
		await Promise.all([send(body), send(body)]);
		expect(tunde().available).toBe(10_500);
		expect(s.transactions[0]).toMatchObject({
			code: 300,
			status: false,
			charged: false,
			statusText: "provider failed it",
		});
		expect(s.histories[0]).toMatchObject({ type: "credit", balance: 10_500 });
		await send(body);
		expect(tunde().available).toBe(10_500);
	});

	it("pending (refunded) -> failed only updates the record", async () => {
		seedTransaction({
			reference: "REF-6",
			status: false,
			charged: false,
			code: 400,
			properties: { resData: { code: 400 } },
		});
		await send({ reference: "REF-6", code: 300, message: "no" });
		expect(tunde().available).toBe(10_000);
		expect(s.transactions[0]).toMatchObject({ code: 300, status: false });
	});

	it("failed -> failed only updates the record", async () => {
		seedTransaction({
			reference: "REF-3",
			status: false,
			code: 300,
			properties: { resData: { code: 300 } },
		});
		await send({ reference: "REF-3", code: 301, message: "still failing" });
		expect(s.transactions[0]).toMatchObject({
			code: 301,
			statusText: "still failing",
			case: "webhook",
		});
		expect(tunde().available).toBe(10_000);
	});
});

describe("a purchase nobody could confirm (ISS-0069, ISS-0070)", () => {
	// paid when it was bought, pending, with the commission held back until somebody knows it was delivered
	const unconfirmed = (properties: object = {}) =>
		seedTransaction({
			status: false,
			statusText: "pending",
			charged: true,
			code: 400,
			reference: "REF-U",
			properties: {
				resData: { code: 400 },
				commissionDue: {
					amount: 10,
					usage: "airtime",
					description: "airtime purchase",
				},
				...properties,
			},
		});
	const act = (handler: string, id: string) =>
		call(handler, {}, { params: { id } });
	const commissions = () => s.histories.filter(h => h.title === "commission");

	it("confirming it pays the held commission, once", async () => {
		const t = unconfirmed();
		expect((await act("successTransaction", t._id)).status).toBe(200);
		await act("successTransaction", t._id);
		expect(tunde().commission).toBe(10);
		expect(tunde().available).toBe(10_000); // paid when bought
		expect(commissions()).toHaveLength(1);
		expect(commissions()[0]).toMatchObject({ amount: 10, balance: 10 });
		expect(s.transactions[0].properties.commissionDue).toBeUndefined();
	});

	it("failing it gives the money back and pays no commission", async () => {
		const t = unconfirmed();
		await act("failTransaction", t._id);
		expect(tunde().available).toBe(10_500);
		expect(tunde().commission).toBeUndefined();
		expect(commissions()).toHaveLength(0);
	});

	it("the provider's callback saying it was delivered pays the commission too", async () => {
		unconfirmed();
		const data = { reference: "REF-U", code: 200, message: "done" };
		const raw = JSON.stringify(data);
		await call(
			"manageTransactionWebhook",
			data,
			{},
			{
				rawBody: raw,
				headers: {
					"x-webhook-signature": hmacSha512("provider-key", raw),
				},
			}
		);
		expect(tunde().commission).toBe(10);
		expect(tunde().available).toBe(10_000);
	});

	it.each(["successTransaction", "failTransaction", "deleteTransaction"])(
		"%s is refused while the provider is still being asked",
		async handler => {
			const t = unconfirmed({ inFlightUntil: Date.now() + 30_000 });
			const r = await act(handler, t._id);
			expect(r.status).toBe(409);
			expect(error(r).msg).toContain("still being processed");
			expect(tunde().available).toBe(10_000);
			expect(s.transactions[0]).toMatchObject({ status: false, charged: true });
		}
	);

	it("the bulk actions pass over one that is still being asked about", async () => {
		const t = unconfirmed({ inFlightUntil: Date.now() + 30_000 });
		for (const handler of [
			"failedMultipleTransaction",
			"successMultipleTransaction",
			"deleteMultipleTransaction",
		])
			await call(handler, { id: [t._id] });
		expect(s.transactions).toHaveLength(1);
		expect(s.transactions[0]).toMatchObject({ status: false, charged: true });
		expect(tunde().available).toBe(10_000);
	});

	it("once the mark has lapsed (the app never finished), the agent settles it", async () => {
		const t = unconfirmed({ inFlightUntil: Date.now() - 1 });
		expect((await act("failTransaction", t._id)).status).toBe(200);
		expect(tunde().available).toBe(10_500);
	});
});
