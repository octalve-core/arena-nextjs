import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { dataModel } from "../support/data";

// AUTHORIZATION AUDIT. Every route registered on every router is enumerated (Router#routes), and each one must be
// in exactly one of the reviewed lists below. A route nobody has decided about has no entry, so it is treated as
// AGENT-ONLY, and the test fails until it really is. So a new route cannot slip in unguarded:
//
//   PUBLIC            no sign-in, on purpose; each entry says why, and a hostile anonymous probe must be refused
//                     or answered harmlessly (never a 2xx that changes anything, never a 5xx)
//   SIGNED_IN         any signed-in person (even a suspended one: account upkeep and read-only lookups)
//   SIGNED_IN_ACTIVE  any signed-in person whose account is active (everything that spends, sends or generates)
//   (nothing listed)  agent-only: `UserAgentAuth` must be in the chain and a customer gets 403 from it
//
// Everything else is enumerated: anonymous requests get 401, the first thing in every protected chain is the
// sign-in check, an active customer is refused by every agent-only route, a suspended customer by every
// SIGNED_IN_ACTIVE route, and an agent by the routes meant for customers alone. This runs the real dispatcher
// against a real MongoDB; no handler behind a guard is reached.
const DB = `arena_it_route_auth_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("AGENT_ACCOUNT_NAME", "DataArena");
vi.stubEnv("MAIL_USER", "inbox@example.test");
// production: the dev tools are off, as they must be on a real site
vi.stubEnv("APP_ENV", "production");
vi.stubEnv("DEV_USERNAME", "dev-user");
vi.stubEnv("DEV_PASSWORD", "dev-pass-1234");
// the provider secrets a deployment has: wrong or missing signatures must still be refused
const SECRETS = {
	PAYSTACK_KEY: "it-paystack-secret",
	MONNIFY_SECRET_KEY: "it-monnify-secret",
	FLUTTERWAVE_HASH_KEY: "it-flutterwave-hash",
	CEBIZ_WEBHOOK_SECRET: "it-cebiz-secret",
	PROVIDER_API_KEY: "it-provider-key",
};
for (const [k, v] of Object.entries(SECRETS)) vi.stubEnv(k, v);

const sendMail = vi.fn();
vi.mock("@/server/lib/mailer", async importOriginal => ({
	...(await importOriginal<typeof import("@/server/lib/mailer")>()),
	EmailGmail: (...args: unknown[]) => sendMail(...args),
}));

// ---------------------------------------------------------------------------------------------------------------
// The reviewed lists. Keys are `METHOD /mount/path` exactly as registered.
// ---------------------------------------------------------------------------------------------------------------

/**
 * Open to anyone on purpose. `expect` is what a hostile anonymous probe (an empty body, no signature) must get.
 * Review notes: every one of these sits behind its mount's per-address rate limit (asserted below); input is
 * validated before anything is read or written; the webhooks refuse unless the sender's signature checks out and
 * refuse everything while their secret is not configured.
 */
const PUBLIC: Record<string, { why: string; expect: number[] }> = {
	"POST /user/register": { why: "sign-up (validated)", expect: [400] },
	"POST /user/login": {
		why: "sign-in (validated, locks the account)",
		expect: [400],
	},
	"PUT /user/reset-password": {
		why: "forgot password: asks for a code by e-mail (limited per address and per e-mail, ISS-0058)",
		expect: [400],
	},
	"POST /user/reset-password": {
		why: "forgot password: the code and the new password (wrong guesses are limited per address)",
		expect: [400],
	},
	"POST /user/otp": {
		why: "activate with the e-mailed code (wrong guesses are limited per address)",
		expect: [400],
	},
	"PATCH /user/resend-otp": {
		why: "ask for the activation code again",
		expect: [400],
	},
	"GET /faqs/": { why: "the public help page", expect: [200] },
	"POST /feedback/": { why: "the contact form (validated)", expect: [400] },
	"GET /setup/": {
		why: "is first-run setup needed (reveals nothing but that)",
		expect: [200],
	},
	"POST /setup/": {
		why: "create the first agent: needs the setup token, once",
		expect: [400, 403],
	},
	"GET /dev/email-inbox": {
		why: "dev tools: 404 where they are off",
		expect: [404],
	},
	"DELETE /dev/email-inbox": {
		why: "dev tools: 404 where they are off",
		expect: [404],
	},
	"POST /wallet/manage-webhook": {
		why: "Paystack webhook (signed)",
		expect: [400],
	},
	"POST /wallet/manage-webhook-monnify": {
		why: "Monnify webhook (signed)",
		expect: [400],
	},
	"POST /wallet/manage-webhook-flutterwave": {
		why: "Flutterwave webhook (shared hash header)",
		expect: [400],
	},
	"POST /wallet/manage-webhook-cebiz": {
		why: "Cebiz webhook (signed)",
		expect: [400],
	},
	"POST /transactions/manage-transaction-webhook": {
		why: "the airtime/data provider's status callback (signed)",
		expect: [400],
	},
};
const WEBHOOKS = Object.keys(PUBLIC).filter(k => /webhook/.test(k));

/** The developer's own endpoint: HTTP Basic against DEV_USERNAME / DEV_PASSWORD (not a signed-in person). */
const DEVELOPER = ["POST /user/register-agent"];

/** Any signed-in person, a suspended one too: account upkeep, and lookups that move no money. */
const SIGNED_IN = [
	"GET /user/register",
	"PUT /user/register",
	"PUT /user/update-avatar",
	"PUT /user/update-password",
	"PUT /user/updateBvn",
	"GET /user/manage-manual-bank",
	"GET /user/manage-referral",
	"GET /direct/cables-packages",
	"GET /direct/cables-types",
	"GET /direct/data",
	"GET /direct/electricity",
	"GET /direct/education",
	"GET /direct/network",
	"POST /file/",
	"GET /data/",
	"GET /airtime/converter",
	"GET /airtime/converter-number",
	"GET /airtime/banks",
	"POST /airtime/banks",
	"POST /cables/validate",
	"POST /electricity/validate",
	"GET /transactions/",
	"GET /wallet/",
	"GET /wallet/manage-wallet-balance",
	"GET /wallet/manage-wallet-stat",
	"POST /wallet/manage-wallet-pin",
	"PUT /wallet/manage-wallet-pin",
	"GET /wallet/manage-wallet",
	"GET /wallet/manage-card",
	"GET /wallet/generate-wallet-reference",
	"GET /settings/",
	"GET /usecase/",
	"GET /notification/",
	"PUT /notification/",
	"PUT /notification/remove-for-me",
	"PATCH /notification/:id",
	"PUT /notification/:id",
	"DELETE /notification/:id",
	"GET /education/",
	"POST /upgrade/",
];

/** Anything that spends, sends, generates a key or an account: the person's account must be active. */
const SIGNED_IN_ACTIVE = [
	"POST /data/buy",
	"POST /airtime/buy",
	"POST /airtime_pin/buy",
	"POST /cables/buy",
	"POST /electricity/buy",
	"POST /education/buy",
	"POST /education/validate",
	"POST /airtime/converter",
	"POST /wallet/manage-paystack",
	"POST /wallet/manage-monnify",
	"POST /wallet/manage-flutterwave",
	"PUT /wallet/manage-bonus",
	"PUT /wallet/manage-commission",
	"PUT /wallet/manage-referral",
	"PUT /wallet/manage-wallet",
	"DELETE /wallet/manage-card",
	"POST /wallet/generate-virtual-account",
	"POST /wallet/generate-virtual-account-cebiz",
	"POST /notification/",
	"POST /keys/",
	"GET /keys/",
	"POST /keys/webhook",
	"PUT /keys/webhook",
];

/** For customers alone: an agent is refused (`UserAgentUserAuth`). */
const CUSTOMERS_ONLY = ["POST /upgrade/", "POST /airtime/converter"];

// ---------------------------------------------------------------------------------------------------------------

let app: typeof import("@/server/http/app");
let auth: typeof import("@/server/middleware/auth");
let limiters: typeof import("@/server/middleware/rate-limiter");
let User: any;

interface Route {
	key: string; // METHOD /mount/path, as registered
	method: string;
	url: string; // a requestable path (path parameters filled in)
	handlers: readonly unknown[];
}
let routes: Route[] = [];
const OID = "64b64b64b64b64b64b64b64b";

beforeAll(async () => {
	app = await import("@/server/http/app");
	auth = await import("@/server/middleware/auth");
	limiters = await import("@/server/middleware/rate-limiter");
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	User = await dataModel("user");
	await User.init();
	routes = app.mounts.flatMap(m =>
		m.router.routes().map(r => {
			const path = m.prefix + (r.path === "/" ? "" : r.path);
			return {
				key: `${r.method} ${m.prefix}${r.path}`,
				method: r.method,
				url: `${app.API_BASE}${path.replace(/:[A-Za-z0-9_]+/g, OID)}`,
				handlers: r.handlers,
			};
		})
	);
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(() => sendMail.mockReset());

let ip = 0;
let n = 0;
const person = (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Route",
		lastName: `Person${n}`,
		email: `route${n}@example.test`,
		telephone: `0807500${String(n).padStart(4, "0")}`,
		bvn: `4400${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `RT${n}`,
		...overrides,
	});
};
const tokenOf = (user: any) =>
	jwt.sign({ id: String(user._id) }, process.env.ACCESS_TOKEN_SECRET!);

const send = async (
	route: Pick<Route, "method" | "url">,
	options: { as?: any; headers?: Record<string, string>; body?: unknown } = {}
) => {
	const headers: Record<string, string> = {
		"content-type": "application/json",
		"x-real-ip": `10.6.${Math.floor(++ip / 250)}.${(ip % 250) + 1}`,
		...options.headers,
	};
	if (options.as) headers.Authorization = tokenOf(options.as);
	const res = await app.handleApi(
		new Request(`http://localhost:3100${route.url}`, {
			method: route.method,
			headers,
			body:
				route.method === "GET"
					? undefined
					: JSON.stringify(options.body === undefined ? {} : options.body),
		})
	);
	const text = await res.text();
	let body: any = null;
	try {
		body = JSON.parse(text);
	} catch {
		/* not JSON */
	}
	return { status: res.status, text, body };
};

const publicKeys = new Set(Object.keys(PUBLIC));
const classified = new Set([
	...publicKeys,
	...DEVELOPER,
	...SIGNED_IN,
	...SIGNED_IN_ACTIVE,
]);
const agentOnly = () => routes.filter(r => !classified.has(r.key));
const needsSignIn = () =>
	routes.filter(r => !publicKeys.has(r.key) && !DEVELOPER.includes(r.key));

describe("the lists describe the routes that exist", () => {
	it("enumerates the whole API", () => {
		expect(routes.length).toBeGreaterThan(100);
		expect(new Set(routes.map(r => r.key)).size).toBe(routes.length);
	});

	it("every reviewed entry is a registered route (no stale entries)", () => {
		const registered = new Set(routes.map(r => r.key));
		for (const key of [
			...publicKeys,
			...DEVELOPER,
			...SIGNED_IN,
			...SIGNED_IN_ACTIVE,
			...CUSTOMERS_ONLY,
		])
			expect(registered.has(key), `${key} is not a registered route`).toBe(
				true
			);
	});

	it("no route is in two lists, except the two that say who may not use them", () => {
		const all = [
			...publicKeys,
			...DEVELOPER,
			...SIGNED_IN,
			...SIGNED_IN_ACTIVE,
		];
		expect(all.filter((k, i) => all.indexOf(k) !== i)).toEqual([]);
	});

	it("every mount has a rate limiter, and it is one of the three tiers", () => {
		const tiers = [
			limiters.apiLimiter,
			limiters.apiLimiterDouble,
			limiters.apiLimiterFive,
		];
		for (const m of app.mounts)
			expect(tiers.includes(m.limiter as any), m.prefix).toBe(true);
	});
});

describe("anonymous callers", () => {
	it("every route that needs a person is answered 401, never a 200 or a 5xx", async () => {
		for (const r of needsSignIn()) {
			const res = await send(r);
			expect(res.status, `${r.key} anonymous`).toBe(401);
			expect(res.body?.error?.[0], `${r.key} anonymous`).toBeTruthy();
		}
	});

	it("a token that is garbage, expired, signed with another secret or for nobody is refused (never a 5xx)", async () => {
		const route = routes.find(
			r => r.key === "GET /wallet/manage-wallet-balance"
		)!;
		const nobody = jwt.sign({ id: OID }, process.env.ACCESS_TOKEN_SECRET!);
		const forged = jwt.sign(
			{ id: OID },
			"another-secret-another-secret-0123456789"
		);
		const expired = jwt.sign({ id: OID }, process.env.ACCESS_TOKEN_SECRET!, {
			expiresIn: -10,
		});
		const cases: [string, number[]][] = [
			["not-a-token", [401]],
			["a.b.c", [403]],
			[forged, [403]],
			[expired, [403]],
			[nobody, [404]],
			["Bearer", [403]],
			["Bearer sk_live_nothing", [403]],
			["Basic Zm9vOmJhcg==", [401]],
		];
		for (const [token, statuses] of cases) {
			const res = await send(route, { headers: { Authorization: token } });
			expect(statuses, `${token} -> ${res.status}`).toContain(res.status);
		}
	});

	it("the first thing in every protected chain is the sign-in check", () => {
		for (const r of needsSignIn())
			expect(r.handlers[0] === auth.UserAuth, `${r.key}`).toBe(true);
	});

	it("each public route is answered harmlessly to an anonymous probe with nothing in it", async () => {
		for (const [key, info] of Object.entries(PUBLIC)) {
			const r = routes.find(x => x.key === key)!;
			const res = await send(r);
			expect(
				info.expect,
				`${key} -> ${res.status} ${res.text.slice(0, 120)}`
			).toContain(res.status);
			expect(res.status).toBeLessThan(500);
		}
		// nothing was written by those probes: no person, and no mail
		expect(await User.countDocuments()).toBe(0);
		expect(sendMail).not.toHaveBeenCalled();
	});

	it("the public routes are rate limited per address", async () => {
		const login = routes.find(r => r.key === "POST /user/login")!;
		const mount = app.mounts.find(m => m.prefix === "/user")!;
		expect(mount.limiter).toBe(limiters.apiLimiterFive); // 300 a minute
		let last = 0;
		for (let i = 0; i < 305; i++)
			last = (
				await app.handleApi(
					new Request(`http://localhost:3100${login.url}`, {
						method: "POST",
						headers: {
							"content-type": "application/json",
							"x-real-ip": "10.99.99.99",
						},
						body: "{}",
					})
				)
			).status;
		expect(last).toBe(429);
	});
});

describe("webhooks fail closed", () => {
	const hook = (key: string) => routes.find(r => r.key === key)!;
	const payload = {
		event: "charge.success",
		data: { reference: "ref-1", amount: 100000 },
		reference: "ref-1",
	};

	it("without a signature, or with a wrong one, while the secret IS configured", async () => {
		for (const key of WEBHOOKS) {
			let res = await send(hook(key), { body: payload });
			expect(res.status, `${key} unsigned`).toBe(400);
			res = await send(hook(key), {
				body: payload,
				headers: {
					"x-paystack-signature": "00".repeat(64),
					"monnify-signature": "00".repeat(64),
					"verif-hash": "wrong",
					"x-cebiz-signature": "00".repeat(64),
					"x-webhook-signature": "00".repeat(64),
				},
			});
			expect(res.status, `${key} wrong signature`).toBe(400);
		}
	});

	it("when the secret is NOT configured, a request that looks signed with 'nothing' is still refused", async () => {
		for (const k of Object.keys(SECRETS)) vi.stubEnv(k, "");
		try {
			for (const key of WEBHOOKS) {
				const res = await send(hook(key), {
					body: payload,
					headers: {
						"x-paystack-signature": "",
						"monnify-signature": "",
						"verif-hash": "",
						"x-cebiz-signature": "",
						"x-webhook-signature": "",
					},
				});
				expect(
					[400, 401, 403, 503],
					`${key} unconfigured -> ${res.status}`
				).toContain(res.status);
			}
		} finally {
			for (const [k, v] of Object.entries(SECRETS)) vi.stubEnv(k, v);
		}
	});
});

describe("a signed-in customer", () => {
	it("is refused by every agent-only route, by the agent guard itself", async () => {
		const customers = await Promise.all([1, 2, 3, 4, 5, 6].map(() => person()));
		const routesToCheck = agentOnly();
		expect(routesToCheck.length).toBeGreaterThan(40);
		let i = 0;
		for (const r of routesToCheck) {
			expect(
				r.handlers.includes(auth.UserAgentAuth),
				`${r.key} has no agent guard`
			).toBe(true);
			const res = await send(r, { as: customers[i++ % customers.length] });
			expect(res.status, `${r.key} as a customer`).toBe(403);
			expect(res.text, `${r.key} was refused by something else`).toContain(
				"available to agent alone"
			);
		}
	});

	it("is not offered any agent guard on the routes listed for customers", () => {
		for (const key of [...SIGNED_IN, ...SIGNED_IN_ACTIVE]) {
			const r = routes.find(x => x.key === key)!;
			expect(r.handlers.includes(auth.UserAgentAuth), key).toBe(false);
		}
	});
});

describe("a suspended customer", () => {
	it("cannot reach anything that spends, sends or generates", async () => {
		const suspended = await Promise.all(
			[1, 2, 3, 4, 5].map(() =>
				person({ status: false, statusText: "suspended" })
			)
		);
		let i = 0;
		for (const key of SIGNED_IN_ACTIVE) {
			const r = routes.find(x => x.key === key)!;
			expect(
				r.handlers.includes(auth.UserActive),
				`${key} has no active guard`
			).toBe(true);
			const res = await send(r, { as: suspended[i++ % suspended.length] });
			expect(res.status, key).toBe(403);
			expect(res.text, key).toContain("Access denied, your account is");
		}
	});

	it("no money-moving verb is left outside SIGNED_IN_ACTIVE: a mutation without the active guard must be listed on purpose", () => {
		// The routes a suspended person may still change something through, reviewed one by one: their own
		// profile, avatar, password, BVN, PIN and notifications, a bank-name lookup and the provider look-ups
		// that only read (cable/meter validation), an upload (their avatar) and an upgrade request (the fee is
		// charged only when an agent approves it, to an account that must be active by then).
		const mayMutate = [
			"PUT /user/register",
			"PUT /user/update-avatar",
			"PUT /user/update-password",
			"PUT /user/updateBvn",
			"POST /file/",
			"POST /airtime/banks",
			"POST /cables/validate",
			"POST /electricity/validate",
			"POST /wallet/manage-wallet-pin",
			"PUT /wallet/manage-wallet-pin",
			"PUT /notification/",
			"PUT /notification/remove-for-me",
			"PATCH /notification/:id",
			"PUT /notification/:id",
			"DELETE /notification/:id",
			"POST /upgrade/",
		];
		const mutatingWithoutGuard = SIGNED_IN.filter(
			k => !k.startsWith("GET ") && !mayMutate.includes(k)
		);
		expect(mutatingWithoutGuard).toEqual([]);
		for (const key of mayMutate) expect(SIGNED_IN).toContain(key);
	});
});

describe("an agent and the customers-only routes", () => {
	it("is refused by the guard", async () => {
		const boss = await person({ privilege: "agent", isAdmin: true });
		for (const key of CUSTOMERS_ONLY) {
			const r = routes.find(x => x.key === key)!;
			expect(r.handlers.includes(auth.UserAgentUserAuth), key).toBe(true);
			const res = await send(r, { as: boss });
			expect(res.status, key).toBe(403);
			expect(res.text, key).toContain("available to user alone");
		}
	});
});

describe("the developer's endpoint", () => {
	const route = () => routes.find(r => r.key === "POST /user/register-agent")!;
	const basic = (user: string, pass: string) =>
		`Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

	it("refuses everything that is not the developer's pair, with 401 and never a 5xx (ISS-0054)", async () => {
		const customer = await person();
		const ok = [401];
		const cases: (string | undefined)[] = [
			undefined,
			"",
			"Basic",
			"Basic ",
			"garbage",
			tokenOf(customer), // a customer's own token
			`Bearer ${tokenOf(customer)}`,
			"Basic !!!not-base64!!!",
			basic("dev-user", "wrong"),
			basic("wrong", "dev-pass-1234"),
			basic("", ""),
			basic("dev-user", ""),
		];
		for (const [i, header] of cases.entries()) {
			const res = await send(route(), {
				// a different address for each: the wrong-pair counter is per address
				headers: {
					...(header === undefined ? {} : { Authorization: header }),
					"x-real-ip": `10.55.0.${i + 1}`,
				},
			});
			expect(ok, `${header ?? "(none)"} -> ${res.status}`).toContain(
				res.status
			);
		}
	});

	it("is closed while the developer credentials are not configured, even to an empty pair", async () => {
		vi.stubEnv("DEV_USERNAME", "");
		vi.stubEnv("DEV_PASSWORD", "");
		try {
			for (const header of [
				basic("", ""),
				basic("undefined", "undefined"),
				"Basic Og==",
			])
				expect(
					(
						await send(route(), {
							headers: { Authorization: header, "x-real-ip": "10.55.1.1" },
						})
					).status
				).toBe(401);
		} finally {
			vi.stubEnv("DEV_USERNAME", "dev-user");
			vi.stubEnv("DEV_PASSWORD", "dev-pass-1234");
		}
	});

	it("counts wrong pairs per address and answers 429, even to the right pair, until the window passes", async () => {
		const headers = { "x-real-ip": "10.55.2.2" };
		for (let i = 0; i < 5; i++)
			expect(
				(
					await send(route(), {
						headers: {
							...headers,
							Authorization: basic("dev-user", `bad${i}`),
						},
					})
				).status
			).toBe(401);
		const res = await send(route(), {
			headers: {
				...headers,
				Authorization: basic("dev-user", "dev-pass-1234"),
			},
		});
		expect(res.status).toBe(429);
	});

	it("lets the right pair through to the handler's own validation", async () => {
		const res = await send(route(), {
			headers: {
				Authorization: basic("dev-user", "dev-pass-1234"),
				"x-real-ip": "10.55.3.3",
			},
		});
		expect(res.status).toBe(400); // the validators ask for the e-mail, name and telephone
		expect(res.text).toContain("Email is required");
	});
});
