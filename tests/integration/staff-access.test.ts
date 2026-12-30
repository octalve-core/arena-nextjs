import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import { dataModel } from "../support/data";
import {
	EVERY_EMPLOYEE,
	STAFF_ROLE_NAMES,
	STAFF_ROLES,
	type StaffRole,
} from "@/shared/staff";

// ADR 0017: an employee may do what their role lists and nothing else. Every route of the API is sent as every role,
// through the real dispatcher and database, so a route added later is refused to employees until somebody lists it.
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("APP_ENV", "production");
vi.mock("@/server/lib/mailer", async importOriginal => ({
	...(await importOriginal<typeof import("@/server/lib/mailer")>()),
	EmailGmail: async () => undefined,
}));
// no provider is reached, whatever a role may call
vi.mock("axios", () => {
	const refuse = async () => {
		throw new Error("no network in tests");
	};
	return {
		default: Object.assign(refuse, {
			get: refuse,
			post: refuse,
			put: refuse,
			delete: refuse,
		}),
	};
});

/**
 * Written out by hand, not read from the table: whatever a role is given later, these stay with the administrator.
 * They create or take money outside the normal flow, delete records, change prices and switches, decide who works
 * here, or spend.
 */
const NEVER_AN_EMPLOYEE = [
	"GET /staff/",
	"POST /staff/",
	"PUT /staff/:id/role",
	"PUT /staff/:id/access",
	"POST /wallet/manage-wallet",
	"PUT /wallet/manage-wallet",
	"POST /wallet/manage-wallet-debit-user",
	"POST /wallet/manage-bonus",
	"POST /transactions/",
	"PUT /transactions/",
	"PUT /transactions/mark-delete",
	"PUT /transactions/:id",
	"PUT /transactions/:id/mark-delete",
	"DELETE /user/manage-users/:user",
	"PUT /user/manage-users/:user",
	"GET /user/manage-users/all-users",
	"POST /user/manage-manual-bank",
	"DELETE /user/manage-manual-bank",
	"POST /settings/",
	"POST /usecase/",
	"POST /data/",
	"PUT /data/:id",
	"DELETE /data/:id",
	"POST /upgrade/:id/approve",
	"POST /upgrade/:id/decline",
	"PUT /airtime/converter/:id",
	"POST /airtime/converter/:id",
	"POST /keys/",
	"GET /keys/",
	"POST /data/buy",
	"POST /airtime/buy",
	"POST /airtime_pin/buy",
	"POST /cables/buy",
	"POST /electricity/buy",
	"POST /education/buy",
];

const ROLE_REFUSAL = "Your role does not include";
const OID = "64b64b64b64b64b64b64b64b";

let app: typeof import("@/server/http/app");
let auth: typeof import("@/server/middleware/auth");
let User: any, ApiKey: any, Wallet: any, Activity: any;
let routes: { key: string; method: string; url: string; signIn: boolean }[] =
	[];

beforeAll(async () => {
	app = await import("@/server/http/app");
	auth = await import("@/server/middleware/auth");
	User = await dataModel("user");
	ApiKey = await dataModel("apikey");
	Wallet = await dataModel("wallet");
	Activity = await dataModel("activity");
	routes = app.mounts.flatMap(m =>
		m.router.routes().map(r => ({
			key: `${r.method} ${m.prefix}${r.path}`,
			method: r.method,
			url: `${app.API_BASE}${m.prefix}${r.path === "/" ? "" : r.path}`.replace(
				/:[A-Za-z0-9_]+/g,
				OID
			),
			signIn: (r.handlers as unknown[]).includes(auth.UserAuth),
		}))
	);
});
beforeEach(async () => {
	for (const model of [Activity, ApiKey, Wallet, User])
		await model.deleteMany({});
});

let n = 0;
const person = (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Staff",
		lastName: `Person${n}`,
		email: `staff${n}@example.test`,
		telephone: `0807600${String(n).padStart(4, "0")}`,
		bvn: `4500${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `ST${n}`,
		...overrides,
	});
};
const employee = (staffRole: string, overrides: object = {}) =>
	person({ privilege: "agent", staffRole, ...overrides });

const send = async (
	route: { method: string; url: string },
	as: any,
	options: { body?: unknown; token?: string; query?: string } = {}
) => {
	n += 1;
	const res = await app.handleApi(
		new Request(`http://localhost:3100${route.url}${options.query ?? ""}`, {
			method: route.method,
			headers: {
				"content-type": "application/json",
				"x-real-ip": `10.7.${Math.floor(n / 250)}.${(n % 250) + 1}`,
				Authorization:
					options.token ??
					// not about to run out: a token that is would be renewed by the first read, and then refused for a change
					jwt.sign(
						{ id: String(as._id), expAt: Date.now() + 24 * 3600 * 1000 },
						process.env.ACCESS_TOKEN_SECRET!
					),
			},
			body:
				route.method === "GET" ? undefined : JSON.stringify(options.body ?? {}),
		})
	);
	const text = await res.text();
	return { status: res.status, text };
};
const to = (method: string, path: string) => ({
	method,
	url: `${app.API_BASE}${path}`,
});

describe("the role table", () => {
	it("names only routes that exist and need a sign-in (a renamed route cannot leave a role behind)", () => {
		const signIn = new Set(routes.filter(r => r.signIn).map(r => r.key));
		for (const key of [
			...EVERY_EMPLOYEE.routes,
			...STAFF_ROLE_NAMES.flatMap(role => STAFF_ROLES[role].routes),
			...NEVER_AN_EMPLOYEE,
		])
			expect(signIn.has(key), key).toBe(true);
	});

	it("gives no role anything that is the administrator's alone", () => {
		for (const role of STAFF_ROLE_NAMES)
			for (const key of NEVER_AN_EMPLOYEE)
				expect(
					[...EVERY_EMPLOYEE.routes, ...STAFF_ROLES[role].routes],
					`${role}: ${key}`
				).not.toContain(key);
	});
});

describe("every route, as every role", () => {
	for (const role of [...STAFF_ROLE_NAMES, "a-role-nobody-knows"])
		it(`${role}: refused by the role everywhere except where the table says otherwise`, async () => {
			// the calls are shared out, so that no one person reaches the rate limit
			const people = await Promise.all(
				Array.from({ length: 6 }, () => employee(role))
			);
			const allowed = new Set<string>([
				...EVERY_EMPLOYEE.routes,
				...(STAFF_ROLES[role as StaffRole]?.routes ?? []),
			]);
			let i = 0;
			let refused = 0;
			for (const route of routes.filter(r => r.signIn)) {
				const res = await send(route, people[i++ % people.length]);
				if (allowed.has(route.key))
					expect(res.text, `${role} ${route.key}`).not.toContain(ROLE_REFUSAL);
				else {
					refused++;
					expect(res.status, `${role} ${route.key}`).toBe(403);
					expect(res.text, `${role} ${route.key}`).toContain(ROLE_REFUSAL);
				}
				expect(res.status, `${role} ${route.key}`).not.toBe(429);
			}
			expect(refused).toBeGreaterThan(60);
		});

	it("an administrator is refused by the role nowhere", async () => {
		const bosses = await Promise.all(
			Array.from({ length: 6 }, () => person({ privilege: "agent" }))
		);
		let i = 0;
		for (const route of routes.filter(r => r.signIn)) {
			const res = await send(route, bosses[i++ % bosses.length]);
			expect(res.text, route.key).not.toContain(ROLE_REFUSAL);
		}
	});
});

describe("ways round a role", () => {
	it("an API key made before the person had a role does not work", async () => {
		const finance = await employee("finance");
		await ApiKey.create({
			user: finance._id,
			live_key: "sk_live_staffkey",
			test_key: "sk_test_staffkey",
		});
		const res = await send(to("GET", "/transactions"), finance, {
			token: "Bearer sk_live_staffkey",
			query: "?type=all",
		});
		expect(res.status).toBe(403);
		expect(res.text).toContain("API access");
	});

	it("a change of role counts from the next request of the same session", async () => {
		const ada = await employee("finance");
		const report = to("GET", "/transactions/sales-report");
		const query = "?period=day&date=2026-12-30";
		expect((await send(report, ada, { query })).status).toBe(200);
		await User.updateOne({ _id: ada._id }, { staffRole: "marketing" });
		expect((await send(report, ada, { query })).status).toBe(403);
	});

	it("a disabled account is refused at once, for reading too, whether an employee or an administrator", async () => {
		for (const overrides of [{ staffRole: "support" }, {}]) {
			const gone = await person({
				privilege: "agent",
				status: false,
				statusText: "suspended",
				...overrides,
			});
			const res = await send(to("GET", "/user/register"), gone);
			expect(res.status).toBe(403);
			expect(res.text).toContain("disabled");
		}
	});

	it("a suspended customer still signs in and reads, as before", async () => {
		const customer = await person({ status: false, statusText: "suspended" });
		expect((await send(to("GET", "/user/register"), customer)).status).toBe(
			200
		);
	});
});

describe("customer support and accounts", () => {
	const reset = (user: any, type: string) => ({
		route: to("PATCH", `/user/manage-users/${user._id}`),
		query: `?type=${type}`,
	});

	it("resets a customer's blocked sign-in, but not their e-mail or telephone (a takeover: change, then reset)", async () => {
		const support = await employee("support");
		const customer = await person();
		const login = reset(customer, "login");
		expect(
			(await send(login.route, support, { query: login.query })).status
		).toBe(200);
		const details = reset(customer, "details");
		const res = await send(details.route, support, {
			query: details.query,
			body: { email: "mine@example.test" },
		});
		expect(res.status).toBe(403);
		expect((await User.findById(customer._id)).email).toBe(customer.email);
	});

	it("reads one customer's profile without the secrets, never a staff member's, and not the whole list", async () => {
		const support = await employee("support");
		const customer = await person();
		const one = (who: any) =>
			send(to("GET", `/user/manage-users/${who._id}`), support, {
				query: "?type=profile",
			});
		const res = await one(customer);
		expect(res.status).toBe(200);
		expect(JSON.parse(res.text).data.email).toBe(customer.email);
		for (const secret of ["password", "bvn", "token"])
			expect(JSON.parse(res.text).data).not.toHaveProperty(secret);
		expect((await one(await person({ privilege: "agent" }))).status).toBe(404);
		expect(
			(await send(to("GET", "/user/manage-users/all-users"), support)).status
		).toBe(403);
	});

	it("does nothing to an account that works for the site; nor does another administrator", async () => {
		const owner = await person({ privilege: "agent" });
		const support = await employee("support");
		const second = await person({ privilege: "agent" });
		for (const [who, whom] of [
			[support, owner],
			[support, second],
			[support, support],
			[second, owner],
			[owner, support],
		])
			for (const type of ["password", "details", "login", "wallet"]) {
				const { route, query } = reset(whom, type);
				const res = await send(route, who, {
					query,
					body: { email: "mine@example.test" },
				});
				expect(res.status, `${who.lastName} -> ${whom.lastName} ${type}`).toBe(
					403
				);
			}
		expect((await User.findById(owner._id)).email).toBe(owner.email);
	});

	it("writes to one customer, not to everybody; marketing may write to everybody", async () => {
		const support = await employee("support");
		const marketing = await employee("marketing");
		const customer = await person();
		const notify = to("POST", "/notification");
		const one = { recipients: String(customer._id), message: "Hello" };
		const all = { multiple: true, message: "Hello all" };
		expect((await send(notify, support, { body: one })).status).toBe(200);
		expect((await send(notify, support, { body: all })).status).toBe(403);
		expect((await send(notify, marketing, { body: all })).status).toBe(200);
	});
});

describe("who hears from customers, and who gets a bonus for everybody", () => {
	it("a customer's message to the admin reaches administrators and support only", async () => {
		const owner = await person({ privilege: "agent" });
		const support = await employee("support");
		await employee("finance");
		await employee("marketing");
		await person({ privilege: "agent", statusText: "suspended" });
		const customer = await person();
		const res = await send(to("POST", "/notification"), customer, {
			body: { multiple: true, message: "Help" },
		});
		expect(res.status).toBe(200);
		const recipients = JSON.parse(res.text).data.recipients.map((r: any) =>
			String(r._id ?? r)
		);
		expect(recipients.sort()).toEqual(
			[String(owner._id), String(support._id)].sort()
		);
	});

	it("a bonus for everybody skips the employees", async () => {
		const owner = await person({ privilege: "agent" });
		const support = await employee("support");
		const customer = await person();
		for (const [i, someone] of [owner, support, customer].entries())
			await Wallet.create({ user: someone._id, wallet_id: `90000000${i}` });
		const res = await send(to("POST", "/wallet/manage-bonus"), owner, {
			body: { amount: 50, title: "Gift", description: "Gift" },
		});
		expect(res.status, res.text).toBe(200);
		const bonusOf = async (someone: any) =>
			Number((await Wallet.findOne({ user: someone._id })).bonus);
		expect(await bonusOf(customer)).toBe(50);
		expect(await bonusOf(support)).toBe(0);
	});
});
