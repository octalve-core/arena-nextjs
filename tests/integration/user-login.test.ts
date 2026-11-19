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
import mongoose from "mongoose";

// ADR 0015, stage 1: signing in and the session's profile go through repositories. Run against a real MongoDB,
// through the real controller: what the database holds afterwards is what is checked (the token the session keeps,
// the failed-attempt count, the suspension, the activity record).
const DB = `arena_it_user_login_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");

let controller: typeof import("@/server/modules/user/user.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any, Login: any, JwtToken: any, Activity: any;
const PASSWORD = "Passw0rd!x";
let hash: string;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/user/user.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	User = (await import("@/server/models/user.model")).default;
	Login = (await import("@/server/models/login.model")).default;
	JwtToken = (await import("@/server/models/jwt-token.model")).default;
	Activity = (await import("@/server/models/activity.model")).default;
	for (const model of [User, Login, JwtToken, Activity]) await model.init();
	hash = await bcrypt.hash(PASSWORD, 4);
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const model of [User, Login, JwtToken, Activity])
		await model.deleteMany({});
});

let n = 0;
const person = async (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Ada",
		lastName: `Test${n}`,
		email: `ada${n}@example.test`,
		telephone: `0803000${String(n).padStart(4, "0")}`,
		bvn: `3333${String(n).padStart(7, "0")}`,
		password: hash,
		isEmailVerified: true,
		privilege: "user",
		referralCode: "REF123",
		...overrides,
	});
};

const call = async (
	handler: (req: any, res: any) => Promise<unknown>,
	req: Record<string, unknown>
) => {
	const headers = (req.headers ?? {}) as Record<string, string>;
	const res = new ApiResponse();
	await handler(
		{
			body: {},
			userAuth: "auth",
			userDomain: "live",
			deviceInfo: { os: "test" },
			headers,
			header: (name: string) => headers[name.toLowerCase()],
			...req,
		},
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};
const signIn = (identifier: string, password = PASSWORD, extra = {}) =>
	call(controller.LoginUser, {
		body: { email: identifier, password },
		...extra,
	});
const loginOf = async (user: any) => Login.findOne({ user: user._id });

describe("signing in", () => {
	it("refuses someone nobody has", async () => {
		const r = await signIn("nobody@example.test");
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			msg: "Email/Telephone does not exist",
			param: "email",
		});
	});

	it("finds the person by e-mail in any letter case, or by telephone", async () => {
		const ada = await person();
		expect((await signIn(ada.email.toUpperCase())).status).toBe(200);
		expect((await signIn(ada.telephone)).status).toBe(200);
	});

	it("asks for a verified e-mail first", async () => {
		const ada = await person({ isEmailVerified: false });
		const r = await signIn(ada.email);
		expect(r.status).toBe(400);
		expect(r.body.error[0].param).toBe("email");
	});

	it("welcomes the person with a token, their profile and no password", async () => {
		const ada = await person();
		const r = await signIn(ada.email);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(`Welcome ${ada.lastName} ${ada.firstName}`);
		expect(r.body.data).toMatchObject({
			email: ada.email,
			privilege: "user",
			slug: ada.slug,
		});
		expect(r.body.data.password).toBeUndefined();
		expect(r.body.data.referralCode).toBeUndefined(); // not part of the sign-in profile
		const payload: any = jwt.verify(
			r.body.token,
			process.env.ACCESS_TOKEN_SECRET!
		);
		expect(String(payload.id)).toBe(String(ada._id));
	});

	it("notes the visit, records the sign-in as an activity, and keeps the token for the channel", async () => {
		const ada = await person();
		const r = await signIn(ada.email, PASSWORD, { userAuth: "webuser" });
		expect((await User.findById(ada._id)).lastVisited).toBeTruthy();
		const held = await JwtToken.find({ user: String(ada._id) });
		expect(held).toHaveLength(1);
		expect(held[0]).toMatchObject({ channel: "webuser", token: r.body.token });
		const activity = await Activity.findOne({ user: ada._id });
		expect(activity).toMatchObject({ message: "Successful Login" });
		expect(String(activity.reference)).toBe(String(ada._id));
	});

	it("a newer sign-in on the same channel replaces the token; another channel keeps its own", async () => {
		const ada = await person();
		const first = await signIn(ada.email, PASSWORD, { userAuth: "auth" });
		await new Promise(r => setTimeout(r, 1100)); // a token carries its issue time to the second
		const second = await signIn(ada.email, PASSWORD, { userAuth: "auth" });
		const app = await signIn(ada.email, PASSWORD, { userAuth: "app" });
		expect(second.body.token).not.toBe(first.body.token);
		const held = await JwtToken.find({ user: String(ada._id) });
		expect(held).toHaveLength(2);
		expect(held.find((t: any) => t.channel === "auth").token).toBe(
			second.body.token
		);
		expect(held.find((t: any) => t.channel === "app").token).toBe(
			app.body.token
		);
	});
});

describe("a wrong password", () => {
	it("is refused with the attempts left, and counted", async () => {
		const ada = await person();
		const r = await signIn(ada.email, "wrong-pass1!");
		expect(r.status).toBe(400);
		expect(r.body.error[0].param).toBe("password");
		expect(r.body.error[0].msg).toMatch(
			/^Invalid password\.\.\.\d attempt remaining$/
		);
		expect((await loginOf(ada)).attempt).toBe(1);
		await signIn(ada.email, "wrong-pass1!");
		expect((await loginOf(ada)).attempt).toBe(2);
	});

	// Kept as it was (ADR 0007): the message counts from the attempt BEFORE this one was recorded, so the first two
	// failures both say 3 remaining, and the fifth failure is the one that suspends.
	it("suspends the account on the fifth failure, for about three hours, and says so", async () => {
		const ada = await person();
		const said: string[] = [];
		for (let i = 0; i < 5; i++) {
			const r = await signIn(ada.email, "wrong-pass1!");
			said.push(r.body.error[0].msg);
		}
		expect(said.slice(0, 4).map(m => m.match(/(\d) attempt/)![1])).toEqual([
			"3",
			"3",
			"2",
			"1",
		]);
		expect(said[4]).toMatch(
			/suspended due to too many attempt.*try again in \d+h:\d+m/
		);
		const login = await loginOf(ada);
		expect(login).toMatchObject({ status: false, statusText: "suspended" });
		const hours = (login.duration.getTime() - Date.now()) / 3_600_000;
		expect(hours).toBeGreaterThan(2.9);
		expect(hours).toBeLessThanOrEqual(3);
	});

	it("while suspended even the right password is refused, and the time left is said", async () => {
		const ada = await person();
		await Login.create({
			user: ada._id,
			status: false,
			statusText: "suspended",
			attempt: 5,
			duration: new Date(Date.now() + 2 * 3_600_000),
		});
		const r = await signIn(ada.email);
		expect(r.status).toBe(400);
		expect(r.body.error[0].param).toBe("login");
		expect(r.body.error[0].msg).toMatch(/try again in \d+h:\d+m/);
	});

	it("once the suspension has run out the account signs in again, and the suspension is counted", async () => {
		const ada = await person();
		await Login.create({
			user: ada._id,
			status: false,
			statusText: "suspended",
			attempt: 5,
			no_of_suspension: 1,
			duration: new Date(Date.now() - 60_000),
		});
		const r = await signIn(ada.email);
		expect(r.status).toBe(200);
		expect((await loginOf(ada)).toObject()).toMatchObject({
			status: true,
			statusText: "active",
			attempt: 0,
			no_of_suspension: 2,
		});
	});

	it("a right password forgets the failed attempts", async () => {
		const ada = await person();
		await signIn(ada.email, "wrong-pass1!");
		await signIn(ada.email, "wrong-pass1!");
		expect((await loginOf(ada)).attempt).toBe(2);
		await signIn(ada.email);
		expect((await loginOf(ada)).attempt).toBe(0);
	});

	it("two wrong passwords at the same moment both count", async () => {
		const ada = await person();
		await signIn(ada.email, "wrong-pass1!"); // the person now has a login record
		await Promise.all([
			signIn(ada.email, "wrong-pass1!"),
			signIn(ada.email, "wrong-pass1!"),
		]);
		expect((await loginOf(ada)).attempt).toBe(3);
	});
});

describe("the signed-in person's profile (getUserDetails)", () => {
	const tokenFor = (id: unknown, expAt: Date) =>
		jwt.sign({ id: String(id), expAt }, process.env.ACCESS_TOKEN_SECRET!);
	const details = (ada: any, token: string, extra = {}) =>
		call(controller.getUserDetails, {
			user: { _id: ada._id },
			headers: { authorization: token },
			...extra,
		});

	it("is not available to the test domain or to API callers", async () => {
		const ada = await person();
		const token = tokenFor(ada._id, new Date(Date.now() + 20 * 3_600_000));
		expect((await details(ada, token, { userDomain: "test" })).status).toBe(
			400
		);
		expect((await details(ada, token, { userAuth: "api" })).status).toBe(400);
	});

	it("returns the profile with the referral code and the administrator flag, and no new token while the old one has hours left", async () => {
		const ada = await person({ isAdmin: true });
		const r = await details(
			ada,
			tokenFor(ada._id, new Date(Date.now() + 20 * 3_600_000))
		);
		expect(r.status).toBe(200);
		expect(r.body.token).toBeNull();
		expect(r.body.data).toMatchObject({
			email: ada.email,
			referralCode: "REF123",
			isAdmin: true,
		});
		expect(r.body.data.password).toBeUndefined();
		expect(await JwtToken.countDocuments()).toBe(0);
	});

	it("issues and keeps a fresh token when the old one has under six hours left", async () => {
		const ada = await person();
		const r = await details(
			ada,
			tokenFor(ada._id, new Date(Date.now() + 2 * 3_600_000)),
			{ userAuth: "webuser" }
		);
		expect(r.status).toBe(200);
		expect(r.body.token).toBeTruthy();
		const held = await JwtToken.findOne({ user: String(ada._id) });
		expect(held).toMatchObject({ channel: "webuser", token: r.body.token });
	});
});
