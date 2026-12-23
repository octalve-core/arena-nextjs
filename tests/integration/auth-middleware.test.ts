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
import { dataModel } from "../support/data";
import { ObjectId } from "../support/object-id";

// ADR 0015, stage 1: the auth middleware reaches the database only through repositories. It is the one piece every
// request passes, so it is tested end to end against a real MongoDB: whoever the database holds is who the request
// is. The same file will run against PostgreSQL when the user and session repositories move.
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("PROVIDER_API_NAME", "provider");

let auth: typeof import("@/server/middleware/auth");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any, ApiKey: any, JwtToken: any, Login: any;

beforeAll(async () => {
	auth = await import("@/server/middleware/auth");
	({ ApiResponse } = await import("@/server/http/response"));
	User = await dataModel("user");
	ApiKey = await dataModel("apikey");
	JwtToken = await dataModel("jwt-token");
	Login = await dataModel("login");
	for (const model of [User, ApiKey, JwtToken, Login]) await model.init();
});
afterAll(async () => {});
beforeEach(async () => {
	for (const model of [User, ApiKey, JwtToken, Login])
		await model.deleteMany({});
});

let n = 0;
const person = async (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Ada",
		lastName: `Test${n}`,
		email: `ada${n}@example.test`,
		telephone: `0800000${String(n).padStart(4, "0")}`,
		bvn: `2222${String(n).padStart(7, "0")}`,
		password: "secret-hash",
		isEmailVerified: true,
		privilege: "user",
		...overrides,
	});
};
const tokenFor = (id: unknown) =>
	jwt.sign({ id: String(id) }, process.env.ACCESS_TOKEN_SECRET!);

/** Runs a middleware the way the dispatcher does: it either calls next(), or has answered the request. */
const run = async (
	middleware: (req: any, res: any, next: () => void) => Promise<unknown>,
	request: {
		headers?: Record<string, string>;
		method?: string;
		body?: object;
	}
) => {
	const headers = Object.fromEntries(
		Object.entries(request.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
	);
	const req: any = {
		method: request.method ?? "GET",
		body: request.body ?? {},
		headers: { "user-agent": "vitest", ...headers },
		header: (name: string) => headers[name.toLowerCase()],
		routes: [],
		ip: "127.0.0.1",
	};
	const res = new ApiResponse();
	let nexted = false;
	await middleware(req, res, () => {
		nexted = true;
	});
	if (nexted) return { nexted, req, status: 200, body: null as any };
	const out = res.toResponse();
	return {
		nexted,
		req,
		status: out.status,
		body: await out.json().catch(() => null),
	};
};

describe("UserAuth: a signed token", () => {
	it("refuses a request with no Authorization header (401)", async () => {
		const r = await run(auth.UserAuth, {});
		expect(r.status).toBe(401);
		expect(r.nexted).toBe(false);
	});

	it("refuses something that is not a three-part token (401)", async () => {
		const r = await run(auth.UserAuth, {
			headers: { Authorization: "not-a-token" },
		});
		expect(r.status).toBe(401);
	});

	it("refuses a token signed with another secret (403)", async () => {
		const ada = await person();
		const r = await run(auth.UserAuth, {
			headers: {
				Authorization: jwt.sign({ id: String(ada._id) }, "someone-else"),
			},
		});
		expect(r.status).toBe(403);
	});

	it("lets a verified person through, as themselves, without their password", async () => {
		const ada = await person();
		const r = await run(auth.UserAuth, {
			headers: { Authorization: tokenFor(ada._id) },
		});
		expect(r.nexted).toBe(true);
		expect(String(r.req.user._id)).toBe(String(ada._id));
		expect(r.req.user.email).toBe(ada.email);
		expect(r.req.user.privilege).toBe("user");
		expect(r.req.user.password).toBeUndefined();
		expect(r.req.userDomain).toBe("live");
		expect(r.req.userAuth).toBe("auth");
	});

	it("records which front end the request came from", async () => {
		const ada = await person();
		const r = await run(auth.UserAuth, {
			headers: { Authorization: tokenFor(ada._id), "frontend-source": "app" },
		});
		expect(r.req.userAuth).toBe("app");
		const other = await run(auth.UserAuth, {
			headers: {
				Authorization: tokenFor(ada._id),
				"frontend-source": "whatever",
			},
		});
		expect(other.req.userAuth).toBe("auth");
	});

	it("answers 404 for a token whose person no longer exists", async () => {
		const gone = new ObjectId();
		const r = await run(auth.UserAuth, {
			headers: { Authorization: tokenFor(gone) },
		});
		expect(r.status).toBe(404);
	});

	it("asks a person whose e-mail is not verified to verify it (400)", async () => {
		const ada = await person({ isEmailVerified: false });
		const r = await run(auth.UserAuth, {
			headers: { Authorization: tokenFor(ada._id) },
		});
		expect(r.status).toBe(400);
		expect(r.body.error[0].param).toBe("email");
	});
});

describe("UserAuth: one active session per channel", () => {
	it("a change (not a read) with an older token is refused when a newer login replaced it", async () => {
		const ada = await person();
		const old = tokenFor(ada._id);
		await JwtToken.create({
			user: String(ada._id),
			token: "the-newer-token",
			channel: "auth",
		});
		const write = await run(auth.UserAuth, {
			method: "POST",
			headers: { Authorization: old },
		});
		expect(write.status).toBe(400);
		expect(write.body.error[0].msg).toMatch(/active on another device/);
		const read = await run(auth.UserAuth, {
			method: "GET",
			headers: { Authorization: old },
		});
		expect(read.nexted).toBe(true);
	});

	it("the token the session holds may change things", async () => {
		const ada = await person();
		const current = tokenFor(ada._id);
		await JwtToken.create({
			user: String(ada._id),
			token: current,
			channel: "auth",
		});
		const write = await run(auth.UserAuth, {
			method: "POST",
			headers: { Authorization: current },
		});
		expect(write.nexted).toBe(true);
	});

	it("a session on another channel does not end this one", async () => {
		const ada = await person();
		const web = tokenFor(ada._id);
		await JwtToken.create({
			user: String(ada._id),
			token: web,
			channel: "auth",
		});
		await JwtToken.create({
			user: String(ada._id),
			token: "other-channel-token",
			channel: "app",
		});
		const write = await run(auth.UserAuth, {
			method: "POST",
			headers: { Authorization: web },
		});
		expect(write.nexted).toBe(true);
	});

	it("a replaced token is not let in by naming a channel that holds no session", async () => {
		const ada = await person();
		await JwtToken.create({
			user: String(ada._id),
			token: "the-newer-token",
			channel: "auth",
		});
		const write = await run(auth.UserAuth, {
			method: "POST",
			headers: { Authorization: tokenFor(ada._id), "frontend-source": "app" },
		});
		expect(write.status).toBe(400);
		expect(write.body.error[0].msg).toMatch(/active on another device/);
	});
});

describe("UserAuth: a reseller's API key", () => {
	const keyFor = async (user: unknown) =>
		ApiKey.create({
			user,
			live_key: `pk_live_${Math.random().toString(36).slice(2)}`,
			test_key: `pk_test_${Math.random().toString(36).slice(2)}`,
		});

	it("the live key acts as the reseller, on the live domain, by api", async () => {
		const reseller = await person({ privilege: "reseller" });
		const key = await keyFor(reseller._id);
		const r = await run(auth.UserAuth, {
			headers: { Authorization: `Bearer ${key.live_key}` },
		});
		expect(r.nexted).toBe(true);
		expect(String(r.req.user._id)).toBe(String(reseller._id));
		expect(r.req.userAuth).toBe("api");
		expect(r.req.userDomain).toBe("live");
	});

	it("the test key acts on the test domain", async () => {
		const reseller = await person({ privilege: "reseller" });
		const key = await keyFor(reseller._id);
		const r = await run(auth.UserAuth, {
			headers: { Authorization: `Bearer ${key.test_key}` },
		});
		expect(r.nexted).toBe(true);
		expect(r.req.userDomain).toBe("test");
	});

	it("an agent may use one too", async () => {
		const agent = await person({ privilege: "agent" });
		const key = await keyFor(agent._id);
		const r = await run(auth.UserAuth, {
			headers: { Authorization: `Bearer ${key.live_key}` },
		});
		expect(r.nexted).toBe(true);
	});

	it("an unknown key is refused (403)", async () => {
		const r = await run(auth.UserAuth, {
			headers: { Authorization: "Bearer pk_live_nope" },
		});
		expect(r.status).toBe(403);
	});

	it("a key whose owner is not (or no longer) a reseller is refused (403)", async () => {
		const customer = await person({ privilege: "user" });
		const key = await keyFor(customer._id);
		const r = await run(auth.UserAuth, {
			headers: { Authorization: `Bearer ${key.live_key}` },
		});
		expect(r.status).toBe(403);
		expect(r.body.error[0].param).toBe("key");
	});
});

describe("UserLoginTimer: a suspended account", () => {
	const attempt = (email: string) =>
		run(auth.UserLoginTimer, { body: { email } });

	it("answers 404 for an e-mail nobody has", async () => {
		expect((await attempt("nobody@example.test")).status).toBe(404);
	});

	it("matches the e-mail without regard to letter case", async () => {
		const ada = await person();
		expect((await attempt(ada.email.toUpperCase())).nexted).toBe(true);
	});

	it("asks for a verified e-mail first (400)", async () => {
		const ada = await person({ isEmailVerified: false });
		expect((await attempt(ada.email)).status).toBe(400);
	});

	it("lets an account with no failed attempts, or an active one, through", async () => {
		const ada = await person();
		expect((await attempt(ada.email)).nexted).toBe(true);
		await Login.create({ user: ada._id, status: true, attempt: 2 });
		expect((await attempt(ada.email)).nexted).toBe(true);
	});

	it("refuses an account that is suspended, and says for how long (403)", async () => {
		const ada = await person();
		await Login.create({
			user: ada._id,
			status: false,
			statusText: "suspended",
			attempt: 5,
			duration: new Date(Date.now() + 3 * 60 * 60 * 1000),
		});
		const r = await attempt(ada.email);
		expect(r.status).toBe(403);
		expect(r.nexted).toBe(false);
		expect(r.body.error[0].msg).toMatch(/try again in \d+h:\d+m/);
	});

	it("lifts a suspension that has run out: active again, attempts cleared, one more suspension counted", async () => {
		const ada = await person();
		await Login.create({
			user: ada._id,
			status: false,
			statusText: "suspended",
			attempt: 5,
			no_of_suspension: 1,
			duration: new Date(Date.now() - 60 * 1000),
		});
		const r = await attempt(ada.email);
		expect(r.nexted).toBe(true);
		const after = (await Login.findOne({ user: ada._id })).toObject();
		expect(after).toMatchObject({
			status: true,
			statusText: "active",
			attempt: 0,
			no_of_suspension: 2,
		});
		expect(after.duration ?? null).toBeNull(); // no end to the suspension: the field is not there
	});
});
