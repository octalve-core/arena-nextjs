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
import { dataModel } from "../support/data";

// ISS-0056, ISS-0057, ISS-0058: the open endpoints that take or send an e-mailed code, driven through the real
// dispatcher (validators, limiter, handler) against a real MongoDB.
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("AGENT_ACCOUNT_NAME", "DataArena");
vi.stubEnv("MAIL_USER", "inbox@example.test");

const sendMail = vi.fn();
vi.mock("@/server/lib/mailer", async importOriginal => ({
	...(await importOriginal<typeof import("@/server/lib/mailer")>()),
	EmailGmail: (...args: unknown[]) => sendMail(...args),
}));

let handleApi: (request: Request) => Promise<Response>;
let resetCodeLimits: () => Promise<void>;
let User: any, Wallet: any, UseCase: any;
const PASSWORD_HASH = bcrypt.hashSync("Old#Passw0rd-1", 4);

beforeAll(async () => {
	({ handleApi } = await import("@/server/http/app"));
	({ resetCodeLimits } = await import("@/server/lib/code-limits"));
	User = await dataModel("user");
	Wallet = await dataModel("wallet");
	UseCase = await dataModel("use-case");
	for (const m of [User, Wallet, UseCase]) await m.init();
});
afterAll(async () => {});
beforeEach(async () => {
	for (const m of [User, Wallet, UseCase]) await m.deleteMany({});
	sendMail.mockReset();
	await resetCodeLimits();
});

let ip = 0;
let n = 0;
const person = (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Code",
		lastName: `Person${n}`,
		email: `code${n}@example.test`,
		telephone: `0807400${String(n).padStart(4, "0")}`,
		bvn: `3300${String(n).padStart(7, "0")}`,
		password: PASSWORD_HASH,
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `CD${n}`,
		...overrides,
	});
};
/** Somebody who has just been sent the password reset code RST99. */
const resetting = () =>
	person({ token: "RST99", isToReset: true, resetCodeIssuedAt: new Date() });

const call = async (
	method: string,
	path: string,
	body: unknown,
	address = `10.4.0.${++ip}`
) => {
	const res = await handleApi(
		new Request(`http://localhost:3100/api/v1${path}`, {
			method,
			headers: { "content-type": "application/json", "x-real-ip": address },
			body: JSON.stringify(body),
		})
	);
	const text = await res.text();
	let parsed: any = null;
	try {
		parsed = JSON.parse(text);
	} catch {
		/* not JSON */
	}
	return { status: res.status, text, body: parsed };
};
const NEW_PASSWORD = "N3w-Passw0rd!";
const still = async (u: any) =>
	bcrypt.compare("Old#Passw0rd-1", (await User.findById(u._id)).password);

describe("the codes are strings (ISS-0056)", () => {
	// A code that is an object is a query: {"$ne": ""} means "any person who has a code". Mongoose accepts it in
	// a filter, so whoever held ANY code first in the collection had their password reset to the caller's.
	const attacks: unknown[] = [
		{ $ne: "" },
		{ $gt: "" },
		{ $regex: "." },
		{ $exists: true },
		["RST99"],
		12345,
		true,
		null,
	];

	it("the password reset code: a query object resets nobody", async () => {
		const ada = await resetting();
		for (const otp of attacks) {
			const r = await call("POST", "/user/reset-password", {
				email: ada.email,
				otp,
				password: NEW_PASSWORD,
			});
			expect(r.status, JSON.stringify(otp)).toBeGreaterThanOrEqual(400);
			expect(r.status, JSON.stringify(otp)).toBeLessThan(500);
		}
		expect(await still(ada)).toBe(true);
		expect((await User.findById(ada._id)).token).toBe("RST99");
	});

	it("the activation code: a query object activates nobody", async () => {
		const ada = await person({
			token: "ACT11",
			isEmailVerified: false,
			status: false,
			statusText: "pending",
		});
		for (const otp of attacks) {
			const r = await call("POST", "/user/otp", { otp });
			expect(r.status, JSON.stringify(otp)).toBeGreaterThanOrEqual(400);
			expect(r.status, JSON.stringify(otp)).toBeLessThan(500);
		}
		const after = await User.findById(ada._id);
		expect(after).toMatchObject({ isEmailVerified: false, token: "ACT11" });
		expect(await Wallet.countDocuments()).toBe(0);
	});

	it("the right code, as a string, still works for both", async () => {
		const ada = await resetting();
		let r = await call("POST", "/user/reset-password", {
			email: ada.email,
			otp: "RST99",
			password: NEW_PASSWORD,
		});
		expect(r.status).toBe(200);
		expect(
			await bcrypt.compare(
				NEW_PASSWORD,
				(await User.findById(ada._id)).password
			)
		).toBe(true);
		const bo = await person({
			token: "ACT22",
			isEmailVerified: false,
			status: false,
			statusText: "pending",
		});
		r = await call("POST", "/user/otp", { otp: "ACT22" });
		expect(r.status).toBe(200);
		expect(await User.findById(bo._id)).toMatchObject({
			isEmailVerified: true,
			status: true,
		});
	});

	it("the e-mail and telephone of sign-in, reset and resend are strings too: an object is refused, never a 500", async () => {
		await person();
		for (const [method, path, body] of [
			["POST", "/user/login", { email: { $ne: "" }, password: "whatever-1" }],
			["POST", "/user/login", { email: "x@y.test", password: { $ne: "" } }],
			["PUT", "/user/reset-password", { email: { $ne: "" } }],
			["PATCH", "/user/resend-otp", { email: { $ne: "" } }],
		] as const) {
			const r = await call(method, path, body);
			expect(r.status, `${method} ${path}`).toBeGreaterThanOrEqual(400);
			expect(r.status, `${method} ${path} ${r.text}`).toBeLessThan(500);
		}
	});
});

describe("a suspended customer cannot reactivate themselves with a code (ISS-0056)", () => {
	it("a password reset code posted to the activation endpoint changes nothing", async () => {
		const ada = await person({
			status: false,
			statusText: "suspended",
		});
		// they ask for a reset code (open to anyone who is verified) ...
		let r = await call("PUT", "/user/reset-password", { email: ada.email });
		expect(r.status).toBe(200);
		const code = (await User.findById(ada._id)).token;
		expect(code).toMatch(/^\d{6}$/);
		// ... and use it on the activation endpoint: it used to switch the account back on
		r = await call("POST", "/user/otp", { otp: code });
		expect(r.status).toBe(404);
		expect(r.body.error[0]).toMatchObject({ msg: "Invalid otp", param: "otp" });
		expect(await User.findById(ada._id)).toMatchObject({
			status: false,
			statusText: "suspended",
			token: code,
		});
		// they can still reset the password with it, as before; the account stays suspended
		r = await call("POST", "/user/reset-password", {
			email: ada.email,
			otp: code,
			password: NEW_PASSWORD,
		});
		expect(r.status).toBe(200);
		expect(await User.findById(ada._id)).toMatchObject({
			status: false,
			statusText: "suspended",
		});
	});

	it("an activation code posted to the password reset endpoint changes nothing", async () => {
		const ada = await person({
			token: "ACT55",
			isEmailVerified: false,
			status: false,
			statusText: "pending",
		});
		const r = await call("POST", "/user/reset-password", {
			email: ada.email,
			otp: "ACT55",
			password: NEW_PASSWORD,
		});
		expect(r.status).toBe(404);
		expect(r.body.error[0]).toMatchObject({ msg: "Invalid otp", param: "otp" });
		expect(await still(ada)).toBe(true);
		expect(await User.findById(ada._id)).toMatchObject({
			token: "ACT55",
			isEmailVerified: false,
		});
	});

	it("an account still waiting for its code is activated, as before", async () => {
		const ada = await person({
			token: "ACT33",
			isEmailVerified: false,
			status: false,
			statusText: "pending",
		});
		const r = await call("POST", "/user/otp", { otp: "ACT33" });
		expect(r.status).toBe(200);
		expect(await User.findById(ada._id)).toMatchObject({
			isEmailVerified: true,
			status: true,
			statusText: "activated",
		});
	});
});

describe("codes cannot be guessed at the mount's call rate (ISS-0057)", () => {
	it("ten wrong codes from one address, on either endpoint, and the eleventh try is 429, even with the right code", async () => {
		const ada = await resetting();
		const address = "10.8.8.8";
		for (let i = 0; i < 5; i++)
			expect(
				(await call("POST", "/user/otp", { otp: `W${i}` }, address)).status
			).toBe(404);
		for (let i = 0; i < 5; i++)
			expect(
				(
					await call(
						"POST",
						"/user/reset-password",
						{ email: ada.email, otp: `X${i}`, password: NEW_PASSWORD },
						address
					)
				).status
			).toBe(404);
		for (const [path, body] of [
			["/user/otp", { otp: "RST99" }],
			[
				"/user/reset-password",
				{ email: ada.email, otp: "RST99", password: NEW_PASSWORD },
			],
		] as const) {
			const r = await call("POST", path, body, address);
			expect(r.status, path).toBe(429);
			expect(r.body.error[0].param).toBe("otp");
		}
		expect(await still(ada)).toBe(true);
		// another address is not affected
		const other = await call(
			"POST",
			"/user/reset-password",
			{ email: ada.email, otp: "RST99", password: NEW_PASSWORD },
			"10.8.8.9"
		);
		expect(other.status).toBe(200);
	});

	it("a right code does not buy back the guesses (a person with one valid code of their own)", async () => {
		await person({
			token: "ACT44",
			isEmailVerified: false,
			status: false,
			statusText: "pending",
		});
		const address = "10.8.9.9";
		for (let i = 0; i < 9; i++)
			await call("POST", "/user/otp", { otp: `W${i}` }, address);
		// the tenth call is the right one: allowed, and it does NOT clear the nine
		expect(
			(await call("POST", "/user/otp", { otp: "ACT44" }, address)).status
		).toBe(200);
		await call("POST", "/user/otp", { otp: "W9" }, address);
		const r = await call("POST", "/user/otp", { otp: "W10" }, address);
		expect(r.status).toBe(429);
	});

	it("asking for a code is limited per e-mail address (five in a quarter of an hour) and per requester", async () => {
		const ada = await person();
		for (let i = 0; i < 5; i++)
			expect(
				(await call("PUT", "/user/reset-password", { email: ada.email })).status
			).toBe(200);
		// a sixth, from yet another address: refused, and nothing more is mailed
		const sent = sendMail.mock.calls.length;
		const r = await call("PUT", "/user/reset-password", { email: ada.email });
		expect(r.status).toBe(429);
		expect(sendMail.mock.calls.length).toBe(sent);
		// the same for the activation code
		const bo = await person({ isEmailVerified: false, token: "OLD11" });
		for (let i = 0; i < 5; i++)
			expect(
				(await call("PATCH", "/user/resend-otp", { email: bo.email })).status
			).toBe(200);
		expect(
			(await call("PATCH", "/user/resend-otp", { email: bo.email })).status
		).toBe(429);
		// one address asking for many different people's codes is stopped too
		const address = "10.8.7.7";
		let last = 0;
		for (let i = 0; i < 35; i++)
			last = (
				await call(
					"PUT",
					"/user/reset-password",
					{ email: `x${i}@example.test` },
					address
				)
			).status;
		expect(last).toBe(429);
	});
});

describe("the lookups themselves refuse anything that is not text (ISS-0056, the second layer)", () => {
	it("a query object, an empty string, a number or nothing finds nobody, whoever holds a code", async () => {
		const { userRepository } =
			await import("@/server/repositories/user.repository");
		const ada = await resetting();
		await person(); // an activated person whose code is "" (used up)
		const since = new Date(0);
		const nothing: unknown[] = [
			{ $ne: "" },
			{ $regex: "." },
			"",
			12345,
			null,
			undefined,
			["RST99"],
		];
		for (const value of nothing) {
			const label = JSON.stringify(value) ?? "undefined";
			expect(
				await userRepository.findByToken(value as any),
				`token ${label}`
			).toBeNull();
			expect(
				await userRepository.findAwaitingReset(ada.email, value as any, since),
				`reset code ${label}`
			).toBeNull();
			expect(
				await userRepository.findAwaitingReset(value as any, "RST99", since),
				`reset address ${label}`
			).toBeNull();
			expect(
				await userRepository.findAwaitingActivation(value as any),
				`activation ${label}`
			).toBeNull();
			expect(
				await userRepository.findByEmail(value as any),
				`email ${label}`
			).toBeNull();
			expect(
				await userRepository.findByTelephone(value as any),
				`telephone ${label}`
			).toBeNull();
			expect(
				await userRepository.findForSignIn(value as any),
				`sign-in ${label}`
			).toBeNull();
		}
		// and the same lookups still work with text
		expect(String((await userRepository.findByToken("RST99"))._id)).toBe(
			String(ada._id)
		);
		expect(String((await userRepository.findByEmail(ada.email))._id)).toBe(
			String(ada._id)
		);
		expect(
			String((await userRepository.findForSignIn(ada.telephone))._id)
		).toBe(String(ada._id));
	});
});
