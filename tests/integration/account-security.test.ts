import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { dataModel } from "../support/data";

// Keeping somebody out of an account: short secrets cannot be guessed by sending many guesses at once, and a session
// ends when it is replaced or the password changes.
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("AGENT_ACCOUNT_NAME", "Data Arena");
vi.stubEnv("PROVIDER_API_NAME", "it-provider");
vi.stubEnv("MAIL_TRANSPORT", "inbox");
vi.stubEnv("LOG_LEVEL", "silent");

let app: typeof import("@/server/http/app");
let limits: typeof import("@/server/lib/code-limits");
let User: any, Wallet: any, UseCase: any, JwtToken: any, Login: any;

beforeAll(async () => {
	app = await import("@/server/http/app");
	limits = await import("@/server/lib/code-limits");
	User = await dataModel("user");
	Wallet = await dataModel("wallet");
	UseCase = await dataModel("use-case");
	JwtToken = await dataModel("jwt-token");
	Login = await dataModel("login");
	await UseCase.create({ transferFund: "enable", registration: "enable" });
});
afterAll(async () => {});
beforeEach(async () => {
	await limits.resetCodeLimits();
});

const PASSWORD = "Passw0rd!x";
const NEW_PASSWORD = "N3w!passw0rd";
let n = 0;
const person = async (over: object = {}) => {
	n += 1;
	const user = await User.create({
		firstName: "Safe",
		lastName: `Person${n}`,
		email: `safe${n}@example.test`,
		telephone: `0806000${String(n).padStart(4, "0")}`,
		bvn: `7700${String(n).padStart(7, "0")}`,
		password: await bcrypt.hash(PASSWORD, 4),
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `SAFE${n}`,
		...over,
	});
	await Wallet.create({
		user: user._id,
		wallet_id: `W-SAFE-${n}`,
		available: 10_000,
		wallet_pin: await bcrypt.hash("4821", 4),
	});
	return user;
};

let ip = 0;
const call = async (
	method: string,
	path: string,
	options: {
		token?: string;
		body?: unknown;
		headers?: Record<string, string>;
		from?: string;
	} = {}
) => {
	const res = await app.handleApi(
		new Request(`http://localhost:3100/api/v1${path}`, {
			method,
			headers: {
				"content-type": "application/json",
				"x-real-ip":
					options.from ?? `10.8.${Math.floor(++ip / 250)}.${(ip % 250) + 1}`,
				...(options.token ? { Authorization: options.token } : {}),
				...options.headers,
			},
			body: method === "GET" ? undefined : JSON.stringify(options.body ?? {}),
		})
	);
	return { status: res.status, body: await res.json().catch(() => null) };
};
const messageOf = (r: { body: any }): string => r.body?.error?.[0]?.msg ?? "";
const signIn = (user: any, password = PASSWORD, channel = "webuser") =>
	call("POST", "/user/login", {
		body: { email: user.email, password },
		headers: { "frontend-source": channel },
	});
const tokenFor = async (user: any, channel = "webuser") => {
	const r = await signIn(user, PASSWORD, channel);
	expect(r.status).toBe(200);
	return r.body.token as string;
};

describe("the transaction PIN", () => {
	const transfer = async (from: any, to: any, pin: string) =>
		call("PUT", "/wallet/manage-wallet", {
			token: jwt.sign(
				{ id: String(from._id) },
				process.env.ACCESS_TOKEN_SECRET!
			),
			body: { type: "email", user: to.email, amount: 100, pin },
		});

	it("is locked after five wrong guesses, even to the right one", async () => {
		const me = await person();
		const friend = await person();
		for (let i = 0; i < 5; i++)
			expect(messageOf(await transfer(me, friend, `100${i}`))).toBe(
				"Invalid wallet pin"
			);
		const right = await transfer(me, friend, "4821");
		expect(right.status).toBe(400);
		expect(messageOf(right)).toMatch(/too many wrong pin/i);
	});

	it("cannot be tried more than five times by sending the guesses together", async () => {
		const me = await person();
		const friend = await person();
		const answers = await Promise.all(
			[...Array(20).keys()].map(i => transfer(me, friend, String(2000 + i)))
		);
		expect(
			answers.filter(a => messageOf(a) === "Invalid wallet pin").length
		).toBeLessThanOrEqual(5);
		expect(answers.every(a => a.status === 400)).toBe(true);
	});

	it("a right PIN forgets the wrong ones before it", async () => {
		const me = await person();
		const friend = await person();
		for (let round = 0; round < 2; round++) {
			for (let i = 0; i < 4; i++) await transfer(me, friend, `300${i}`);
			expect((await transfer(me, friend, "4821")).status).toBe(200);
		}
	});

	it("cannot be read back through the change-PIN form", async () => {
		const me = await person();
		const token = await tokenFor(me);
		const change = (oldPin: string, pin: string) =>
			call("PUT", "/wallet/manage-wallet-pin", {
				token,
				headers: { "frontend-source": "webuser" },
				body: { oldPin, pin },
			});
		// the old PIN is wrong: nothing may be said about whether the "new" one is the current one
		const guess = await change("0000", "4821");
		expect(guess.status).toBe(400);
		expect(JSON.stringify(guess.body)).not.toMatch(/cannot be the same/i);
		for (let i = 0; i < 4; i++) await change("0000", "1111");
		expect(messageOf(await change("4821", "1357"))).toMatch(
			/too many wrong pin/i
		);
	});
});

describe("signing in", () => {
	it("checks at most five passwords, however many arrive together", async () => {
		const me = await person();
		const answers = await Promise.all(
			[...Array(30).keys()].map(i => signIn(me, `wrong-${i}-Aa1!`))
		);
		expect(answers.every(a => a.status === 400)).toBe(true);
		const checked = answers.filter(a =>
			/invalid password/i.test(messageOf(a))
		).length;
		expect(checked).toBeLessThanOrEqual(5);
		expect((await signIn(me)).status).toBe(400);
		expect(await Login.findOne({ user: me._id })).toMatchObject({
			status: false,
			statusText: "suspended",
		});
	});

	it("a count left full by nothing still in progress ends in the timed suspension", async () => {
		const me = await person();
		await Login.create({
			user: me._id,
			attempt: 5,
			updatedAt: new Date(Date.now() - 10 * 60_000),
		});
		expect((await signIn(me)).status).toBe(400);
		expect(await Login.findOne({ user: me._id })).toMatchObject({
			status: false,
			statusText: "suspended",
		});
	});
});

describe("five-digit codes", () => {
	it("only ten wrong ones per address are looked up, even sent together", async () => {
		const answers = await Promise.all(
			[...Array(30).keys()].map(i =>
				call("POST", "/user/otp", {
					from: "10.99.0.1",
					body: { otp: String(10000 + i) },
				})
			)
		);
		expect(answers.filter(a => a.status === 404).length).toBeLessThanOrEqual(
			10
		);
		expect(answers.filter(a => a.status === 429).length).toBeGreaterThanOrEqual(
			20
		);
	});
});

describe("a password reset code", () => {
	/** asks for a code the way the page does and reads it where only a test can */
	const ask = async (user: any) => {
		const r = await call("PUT", "/user/reset-password", {
			body: { email: user.email },
		});
		expect(r.status).toBe(200);
		return (await User.findOne({ _id: user._id }).select("+token"))
			.token as string;
	};
	const reset = (email: string | undefined, otp: string) =>
		call("POST", "/user/reset-password", {
			body: { email, otp, password: NEW_PASSWORD },
		});
	const wrong = (code: string) => (code === "000000" ? "000001" : "000000");

	it("works only with the address it was sent to, and once", async () => {
		const me = await person();
		const other = await person();
		const code = await ask(me);
		expect(code).toMatch(/^\d{6}$/);
		expect((await reset(undefined, code)).status).toBe(400);
		expect((await reset(other.email, code)).status).toBe(404);
		expect((await reset(me.email, code)).status).toBe(200);
		expect((await reset(me.email, code)).status).toBe(404);
	});

	it("stops working after half an hour", async () => {
		const me = await person();
		const code = await ask(me);
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			vi.setSystemTime(Date.now() + 31 * 60_000);
			expect((await reset(me.email, code)).status).toBe(404);
		} finally {
			vi.useRealTimers();
		}
	});

	it("is locked for the account after ten wrong ones, whatever address they come from", async () => {
		const me = await person();
		const code = await ask(me);
		const answers: number[] = [];
		// every call comes from a new address
		for (let i = 0; i < 10; i++)
			answers.push((await reset(me.email, wrong(code))).status);
		expect(answers).toEqual(Array(10).fill(404));
		expect((await reset(me.email, code)).status).toBe(429);
		// a new code does not start the count over
		expect((await reset(me.email, await ask(me))).status).toBe(429);
		// and nobody else is affected
		const other = await person();
		expect((await reset(other.email, await ask(other))).status).toBe(200);
	});
});

describe("a session", () => {
	/** A write that changes nothing: refused at the door when the session has ended, by the form when it has not. */
	const write = (token: string, channel = "webuser") =>
		call("PUT", "/user/update-password", {
			token,
			headers: { "frontend-source": channel },
			body: { oldPassword: "not-it-Aa1!", newPassword: NEW_PASSWORD },
		});
	const ended = (r: { body: any }) =>
		/another device|session has ended/i.test(messageOf(r));
	const read = (token: string) => call("GET", "/user/register", { token });
	const nearExpiry = (user: any) =>
		jwt.sign(
			{ id: String(user._id), expAt: new Date(Date.now() + 3_600_000) },
			process.env.ACCESS_TOKEN_SECRET!
		);

	it("replaced by a newer login cannot write by naming another channel", async () => {
		const me = await person();
		const old = jwt.sign(
			{ id: String(me._id), v: 0, old: true },
			process.env.ACCESS_TOKEN_SECRET!
		);
		const current = await tokenFor(me);
		expect(ended(await write(current))).toBe(false);
		for (const channel of ["webuser", "app", "anything-else"])
			expect(ended(await write(old, channel))).toBe(true);
	});

	it("on the web and in the app both stay usable", async () => {
		const me = await person();
		const web = await tokenFor(me, "webuser");
		const phone = await tokenFor(me, "app");
		expect(ended(await write(web, "webuser"))).toBe(false);
		expect(ended(await write(phone, "app"))).toBe(false);
	});

	it("that was replaced cannot renew itself into a current one", async () => {
		const me = await person();
		await tokenFor(me);
		const r = await read(nearExpiry(me));
		expect(r.status).toBe(200);
		expect(r.body.token ?? null).toBeNull();
	});

	it("that is current is still renewed when it is about to expire", async () => {
		const me = await person();
		const old = nearExpiry(me);
		await JwtToken.create({ userId: me._id, channel: "webuser", token: old });
		const r = await call("GET", "/user/register", {
			token: old,
			headers: { "frontend-source": "webuser" },
		});
		expect(typeof r.body.token).toBe("string");
		expect(ended(await write(r.body.token))).toBe(false);
	});

	it("ends everywhere when the password is changed, and this device gets a new one", async () => {
		const me = await person();
		const phone = await tokenFor(me, "app");
		const web = await tokenFor(me, "webuser");
		const r = await call("PUT", "/user/update-password", {
			token: web,
			headers: { "frontend-source": "webuser" },
			body: { oldPassword: PASSWORD, newPassword: NEW_PASSWORD },
		});
		expect(r.status).toBe(200);
		for (const token of [web, phone]) {
			expect((await read(token)).status).toBe(403);
			expect((await write(token)).status).toBe(403);
		}
		expect((await read(r.body.token)).status).toBe(200);
		expect(ended(await write(r.body.token))).toBe(false);
		// signing in again works as before
		const again = await signIn(me, NEW_PASSWORD);
		expect((await read(again.body.token)).status).toBe(200);
	});

	it("ends when the password is reset with an e-mailed code", async () => {
		const me = await person();
		const token = await tokenFor(me);
		await User.updateOne(
			{ _id: me._id },
			{ token: "543210", isToReset: true, resetCodeIssuedAt: new Date() }
		);
		const r = await call("POST", "/user/reset-password", {
			body: { email: me.email, otp: "543210", password: NEW_PASSWORD },
		});
		expect(r.status).toBe(200);
		expect((await read(token)).status).toBe(403);
	});

	it("ends when an agent resets the person's password", async () => {
		const agent = await person({ privilege: "agent", isAdmin: true });
		const me = await person();
		const token = await tokenFor(me);
		const r = await call(
			"PATCH",
			`/user/manage-users/${me._id}?type=password`,
			{
				token: await tokenFor(agent),
				headers: { "frontend-source": "webuser" },
			}
		);
		expect(r.status).toBe(200);
		expect((await read(token)).status).toBe(403);
	});
});
