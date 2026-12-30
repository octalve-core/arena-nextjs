import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { dataModel } from "../support/data";

// Administration (ADR 0017): making, changing and disabling the accounts of the people who run the site, from the
// invitation to the first sign-in, through the real dispatcher and database. Only the e-mail is caught.
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("APP_ENV", "production");
const sendMail = vi.fn();
vi.mock("@/server/lib/mailer", async importOriginal => ({
	...(await importOriginal<typeof import("@/server/lib/mailer")>()),
	EmailGmail: (...args: unknown[]) => sendMail(...args),
}));

let app: typeof import("@/server/http/app");
let User: any, Wallet: any, Activity: any, JwtToken: any, Login: any;

beforeAll(async () => {
	app = await import("@/server/http/app");
	User = await dataModel("user");
	Wallet = await dataModel("wallet");
	Activity = await dataModel("activity");
	JwtToken = await dataModel("jwt-token");
	Login = await dataModel("login");
});
let owner: any;
beforeEach(async () => {
	for (const model of [Activity, JwtToken, Login, Wallet, User])
		await model.deleteMany({});
	sendMail.mockReset().mockResolvedValue(undefined);
	owner = await person({ privilege: "agent", firstName: "Ngozi" });
});

let n = 0;
const person = (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Some",
		lastName: `Body${n}`,
		email: `body${n}@example.test`,
		telephone: `0807700${String(n).padStart(4, "0")}`,
		bvn: `4600${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `SM${n}`,
		...overrides,
	});
};
const send = async (
	method: string,
	path: string,
	{ as, body, token }: { as?: any; body?: unknown; token?: string } = {}
) => {
	n += 1;
	const authorization =
		token ??
		(as && jwt.sign({ id: String(as._id) }, process.env.ACCESS_TOKEN_SECRET!));
	const res = await app.handleApi(
		new Request(`http://localhost:3100${app.API_BASE}${path}`, {
			method,
			headers: {
				"content-type": "application/json",
				"x-real-ip": `10.8.${Math.floor(n / 250)}.${(n % 250) + 1}`,
				...(authorization ? { Authorization: authorization } : {}),
			},
			body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
		})
	);
	return { status: res.status, body: (await res.json()) as any };
};
const ada = {
	firstName: "Ada",
	lastName: "Obi",
	email: "Ada.Obi@Example.test",
	telephone: "08031112222",
	role: "finance",
};
const invite = (overrides: object = {}, as: any = owner) =>
	send("POST", "/staff", { as, body: { ...ada, ...overrides } });

describe("a new staff account", () => {
	it("goes from the invitation to the first sign-in, and nobody else ever sees the code or the password", async () => {
		const made = await invite();
		expect(made.status, JSON.stringify(made.body)).toBe(200);
		expect(made.body.data).toMatchObject({
			firstName: "Ada",
			email: "ada.obi@example.test",
			staffRole: "finance",
			state: "invited",
			lastVisited: null,
			isOwner: false,
			isYou: false,
		});
		const [invitation] = sendMail.mock.calls[0];
		expect(invitation.email).toBe("ada.obi@example.test");
		expect(invitation.token).toMatch(/^\d{5}$/);
		expect(JSON.stringify(made.body)).not.toContain(invitation.token);

		// nothing opens before the code is used
		const activated = await send("POST", "/user/otp", {
			body: { otp: invitation.token },
		});
		expect(activated.status, JSON.stringify(activated.body)).toBe(200);
		const [welcome] = sendMail.mock.calls[1];
		expect(welcome.password).toBeTruthy();
		expect(JSON.stringify(activated.body)).not.toContain(welcome.password);

		const signedIn = await send("POST", "/user/login", {
			body: { email: ada.email, password: welcome.password },
		});
		expect(signedIn.status, JSON.stringify(signedIn.body)).toBe(200);
		expect(signedIn.body.data).toMatchObject({
			privilege: "agent",
			staffRole: "finance",
		});
		const me = await send("GET", "/user/register", {
			token: signedIn.body.token,
		});
		expect(me.body.data.staffRole).toBe("finance");
	});

	it("has one wallet, and is written down with who made it", async () => {
		const made = await invite();
		const id = made.body.data._id;
		expect(await Wallet.countDocuments({ user: id })).toBe(1);
		const line = await Activity.findOne({ reference: id });
		expect(String(line.user)).toBe(String(owner._id));
		expect(line.message).toBe("created staff account for Obi Ada (Finance)");
	});

	it("may be an administrator, who has no role", async () => {
		const made = await invite({ role: "administrator" });
		expect(made.body.data.staffRole).toBeNull();
		expect((await send("GET", "/staff", { as: owner })).body.data.length).toBe(
			2
		);
	});

	it("is never a customer's account, even with the same e-mail in other letters", async () => {
		const customer = await person({ email: "ada.obi@example.test" });
		const res = await invite();
		expect(res.status).toBe(400);
		expect(res.body.error[0].param).toBe("email");
		expect((await User.findById(customer._id)).privilege).toBe("user");
		expect(sendMail).not.toHaveBeenCalled();
	});

	it("says which of the two is taken, or both", async () => {
		await person({ email: "ada.obi@example.test", telephone: ada.telephone });
		const res = await invite();
		expect(res.body.error.map((e: any) => e.param)).toEqual([
			"email",
			"telephone",
		]);
	});

	it("is refused, with nothing saved, when something in the form is wrong", async () => {
		for (const [bad, param] of [
			[{ firstName: " " }, "firstName"],
			[{ lastName: undefined }, "lastName"],
			[{ email: "not-an-email" }, "email"],
			[{ email: { $ne: null } }, "email"],
			[{ telephone: "+2348031112222" }, "telephone"],
			[{ telephone: "0803111222" }, "telephone"],
			[{ role: "owner" }, "role"],
			[{ role: "constructor" }, "role"],
			[{ role: "" }, "role"],
		] as const) {
			const res = await invite(bad);
			expect(res.status, JSON.stringify(bad)).toBe(400);
			expect(res.body.error[0].param, JSON.stringify(bad)).toBe(param);
		}
		expect(await User.countDocuments({ privilege: "agent" })).toBe(1);
	});

	it("leaves nothing behind when the e-mail cannot be sent", async () => {
		sendMail.mockRejectedValueOnce(new Error("mail is down"));
		const res = await invite();
		expect(res.status).toBe(502);
		expect(await User.countDocuments({ privilege: "agent" })).toBe(1);
		expect(await Wallet.countDocuments()).toBe(0);
		expect((await invite()).status).toBe(200); // the same address can be tried again
	});

	it("asked for twice at the same moment is made once", async () => {
		const answers = await Promise.all([invite(), invite()]);
		expect(answers.map(a => a.status).sort()).toEqual([200, 400]);
		expect(await User.countDocuments({ email: "ada.obi@example.test" })).toBe(
			1
		);
	});
});

describe("the list", () => {
	it("shows everyone who works for the site, no customer, and no secret", async () => {
		await person();
		await invite();
		const res = await send("GET", "/staff", { as: owner });
		expect(res.body.data.map((p: any) => [p.firstName, p.isOwner])).toEqual([
			["Ngozi", true],
			["Ada", false],
		]);
		expect(res.body.data[0].isYou).toBe(true);
		for (const secret of ["password", "token", "bvn", "wallet"])
			expect(res.body.data[1]).not.toHaveProperty(secret);
	});
});

describe("changing and disabling", () => {
	const change = (id: unknown, role: string, as: any = owner) =>
		send("PUT", `/staff/${id}/role`, { as, body: { role } });
	const access = (id: unknown, active: unknown, as: any = owner) =>
		send("PUT", `/staff/${id}/access`, { as, body: { active } });

	it("changes a role, both ways, and writes it down", async () => {
		const id = (await invite()).body.data._id;
		expect((await change(id, "support")).body.data.staffRole).toBe("support");
		expect((await change(id, "administrator")).body.data.staffRole).toBeNull();
		expect((await User.findById(id)).staffRole ?? null).toBeNull();
		const lines = await Activity.find({ reference: id });
		expect(lines.map((l: any) => l.message)).toContain(
			"changed Obi Ada's role to Administrator"
		);
	});

	it("disables: signed out at once, cannot sign in again; enabling restores both", async () => {
		const password = "@Correct1";
		const staff = await person({
			privilege: "agent",
			staffRole: "support",
			password: await bcrypt.hash(password, 4),
		});
		const signIn = () =>
			send("POST", "/user/login", {
				body: { email: staff.email, password },
			});
		const { token } = (await signIn()).body;
		const read = () => send("GET", "/user/register", { token });
		expect((await read()).status).toBe(200);

		expect((await access(staff._id, false)).body.data.state).toBe("disabled");
		expect((await read()).status).toBe(403);
		const refused = await signIn();
		expect(refused.status).toBe(403);
		expect(refused.body.token).toBeUndefined();

		expect((await access(staff._id, true)).body.data.state).toBe("active");
		expect((await read()).status).toBe(200);
		expect((await signIn()).status).toBe(200);
	});

	it("tells nobody that an account is disabled unless they know its password", async () => {
		const staff = await person({
			privilege: "agent",
			staffRole: "support",
			statusText: "suspended",
			password: await bcrypt.hash("@Correct1", 4),
		});
		const res = await send("POST", "/user/login", {
			body: { email: staff.email, password: "@Wrong123" },
		});
		expect(JSON.stringify(res.body)).not.toContain("disabled");
	});

	it("an invitation withdrawn before it was used cannot be used", async () => {
		const id = (await invite()).body.data._id;
		const code = sendMail.mock.calls[0][0].token;
		await access(id, false);
		const use = () => send("POST", "/user/otp", { body: { otp: code } });
		expect((await use()).status).toBe(404);
		expect((await User.findById(id)).isEmailVerified).toBe(false);
		// given back, it works, and the person is asked for the code as at first
		expect((await access(id, true)).body.data.state).toBe("invited");
		expect((await use()).status).toBe(200);
	});

	it("nobody changes the owner or themselves; a customer is not found", async () => {
		const second = (await invite({ role: "administrator" })).body.data;
		await User.updateOne(
			{ _id: second._id },
			{ isEmailVerified: true, status: true, statusText: "activated" }
		);
		const customer = await person();
		for (const [id, as, status] of [
			[owner._id, second, 400],
			[owner._id, owner, 400],
			[second._id, second, 400],
			[customer._id, owner, 404],
			["64b64b64b64b64b64b64b64b", owner, 404],
			["nonsense", owner, 400],
		] as const) {
			expect((await change(id, "support", as)).status, `role ${id}`).toBe(
				status
			);
			expect((await access(id, false, as)).status, `access ${id}`).toBe(status);
		}
		const after = await User.findById(owner._id);
		expect(after.staffRole ?? null).toBeNull();
		expect(after.statusText).toBe("activated");
		expect((await User.findById(customer._id)).statusText).toBe("activated");
	});

	it("wants a plain yes or no for access, not something that looks like one", async () => {
		const id = (await invite()).body.data._id;
		for (const active of ["false", 0, null, undefined])
			expect((await access(id, active)).status, String(active)).toBe(400);
	});
});

describe("the site's own account stays the owner's", () => {
	it("a later administrator is not mistaken for the owner", async () => {
		await invite({ role: "administrator" });
		const { userRepository } =
			await import("@/server/repositories/user.repository");
		expect(String((await userRepository.findAgent())._id)).toBe(
			String(owner._id)
		);
	});
});
