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
import mongoose from "mongoose";

// ADR 0015, stage 1: the signed-in person's own account (profile, picture, password), the administrator's
// suspend/switch of a customer, the manual bank accounts and resending the e-mail code go through repositories.
// Real MongoDB, real controller; what the database holds afterwards is what is checked.
const DB = `arena_it_user_account_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");

const world = vi.hoisted(() => ({
	sent: [] as any[],
	failMail: null as null | string,
	paystack: { account_name: "ADA TEST", account_number: "0123456789" } as any,
	paystackFails: null as null | string,
}));
vi.mock("@/server/lib/mailer", () => ({
	EmailGmail: async (details: any) => {
		if (world.failMail) throw new Error(world.failMail);
		world.sent.push(details);
	},
}));
vi.mock("axios", () => ({
	default: {
		get: async () => {
			if (world.paystackFails)
				throw Object.assign(new Error("boom"), {
					response: { data: { message: world.paystackFails } },
				});
			return { data: { data: world.paystack } };
		},
		post: async () => ({ data: {} }),
		put: async () => ({ data: {} }),
		delete: async () => ({ data: {} }),
	},
}));

let controller: typeof import("@/server/modules/user/user.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any, Content: any, ManualAccount: any, Activity: any, Wallet: any;
const PASSWORD = "Passw0rd!x";
let hash: string;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/user/user.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	User = (await import("@/server/models/user.model")).default;
	Content = (await import("@/server/models/content.model")).default;
	ManualAccount = (await import("@/server/models/manual-account.model"))
		.default;
	Activity = (await import("@/server/models/activity.model")).default;
	Wallet = (await import("@/server/models/wallet.model")).default;
	for (const m of [User, Content, ManualAccount, Activity, Wallet])
		await m.init();
	hash = await bcrypt.hash(PASSWORD, 4);
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const m of [User, Content, ManualAccount, Activity, Wallet])
		await m.deleteMany({});
	world.sent.length = 0;
	world.failMail = null;
	world.paystackFails = null;
});

const call = async (
	handler: (req: any, res: any) => Promise<unknown>,
	req: Record<string, unknown>
) => {
	const res = new ApiResponse();
	await handler(
		{
			body: {},
			params: {},
			query: {},
			userAuth: "auth",
			userDomain: "live",
			deviceInfo: { os: "test" },
			headers: {},
			...req,
		},
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};

let n = 0;
const person = async (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Ada",
		lastName: `Acct${n}`,
		email: `acct${n}@example.test`,
		telephone: `0805100${String(n).padStart(4, "0")}`,
		bvn: `6666${String(n).padStart(7, "0")}`,
		password: hash,
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `ACC${n}`,
		...overrides,
	});
};
const asUser = (u: any, extra: object = {}) => ({
	user: u.toObject ? u.toObject() : u,
	...extra,
});
const activities = (user?: any) =>
	Activity.find(user ? { user: user._id } : {});

describe("the profile (updateUserProfile)", () => {
	const update = (u: any, body: object, extra = {}) =>
		call(controller.updateUserProfile, { ...asUser(u), body, ...extra });

	it("changes only what was sent, lower-cases the gender, records it, and returns the profile", async () => {
		const ada = await person({ bio: "old bio", gender: "female" });
		const r = await update(ada, { firstName: "Adaeze", gender: "MALE" });
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Profile updated successfully");
		const after = await User.findById(ada._id);
		expect(after).toMatchObject({
			firstName: "Adaeze",
			lastName: ada.lastName,
			bio: "old bio",
			gender: "male",
		});
		expect(r.body.data).toMatchObject({ firstName: "Adaeze", gender: "male" });
		expect(r.body.data.password).toBeUndefined();
		const [a] = await activities(ada);
		expect(a.message).toBe("Update Profile details");
	});

	it("refuses a date of birth that is not a date, or is in the future, and changes nothing", async () => {
		const ada = await person();
		const bad = await update(ada, { date_of_birth: "not-a-date" });
		expect(bad.status).toBe(400);
		expect(bad.body.error[0].param).toBe("date_of_birth");
		const future = await update(ada, {
			date_of_birth: new Date(Date.now() + 5 * 86_400_000).toISOString(),
			firstName: "Changed",
		});
		expect(future.status).toBe(400);
		expect((await User.findById(ada._id)).firstName).toBe("Ada");
	});

	it("is not available to the test domain or to API callers", async () => {
		const ada = await person();
		expect(
			(await update(ada, { bio: "x" }, { userDomain: "test" })).status
		).toBe(400);
		expect((await update(ada, { bio: "x" }, { userAuth: "api" })).status).toBe(
			400
		);
		expect((await User.findById(ada._id)).bio).toBe("");
	});
});

describe("the profile picture (updateUserLogo)", () => {
	const file = (id: string) => ({
		url: `https://cdn.example.test/${id}.png`,
		id,
		format: "png",
		type: "image",
		name: id,
	});
	const logo = (u: any, avatar: any) =>
		call(controller.updateUserLogo, { ...asUser(u), body: { avatar } });

	it("saves the file, points the person at it, owns it, and returns the profile with the picture", async () => {
		const ada = await person();
		const r = await logo(ada, file("pic-1"));
		expect(r.status).toBe(200);
		const after = await User.findById(ada._id);
		const saved = await Content.findById(after.avatar);
		expect(saved).toMatchObject({ url: file("pic-1").url, id: "pic-1" });
		expect(String(saved.user)).toBe(String(ada._id));
		expect(String(saved.reference)).toBe(String(ada._id));
		expect(r.body.data.avatar).toMatchObject({ url: file("pic-1").url });
		expect((await activities(ada))[0].message).toBe("Update Avatar");
	});

	it("a new picture replaces the old one, and the old file record is removed", async () => {
		const ada = await person();
		await logo(ada, file("pic-1"));
		const withOld = await User.findById(ada._id);
		await logo(withOld, file("pic-2"));
		expect(await Content.countDocuments()).toBe(1);
		const after = await User.findById(ada._id);
		expect((await Content.findById(after.avatar)).id).toBe("pic-2");
	});

	it("a file response missing its fields is refused and nothing is saved", async () => {
		const ada = await person();
		const r = await logo(ada, { url: "https://cdn.example.test/x.png" });
		expect(r.status).toBe(400);
		expect(r.body.error.length).toBeGreaterThan(0);
		expect(await Content.countDocuments()).toBe(0);
		expect((await User.findById(ada._id)).avatar).toBeUndefined();
	});
});

describe("changing the password (updatePassword)", () => {
	const change = (u: any, oldPassword: string, newPassword: string) =>
		call(controller.updatePassword, {
			...asUser(u),
			body: { oldPassword, newPassword },
		});

	it("with the right old password and a strong new one: changes it and records it", async () => {
		const ada = await person();
		const r = await change(ada, PASSWORD, "N3w-Passw0rd!");
		expect(r.status).toBe(200);
		const after = await User.findById(ada._id);
		expect(await bcrypt.compare("N3w-Passw0rd!", after.password)).toBe(true);
		expect((await activities(ada))[0].message).toBe("Update Password");
	});

	it("refuses a wrong old password, a weak new one, and the same one again; nothing changes", async () => {
		const ada = await person();
		const wrong = await change(ada, "nope-nope1!", "N3w-Passw0rd!");
		expect(wrong.body.error.map((e: any) => e.param)).toContain("oldPassword");
		const weak = await change(ada, PASSWORD, "weak");
		expect(weak.body.error.map((e: any) => e.param)).toContain("newPassword");
		const same = await change(ada, PASSWORD, PASSWORD);
		expect(same.body.error[0].msg).toMatch(/cannot be the same/);
		expect((await User.findById(ada._id)).password).toBe(ada.password);
		expect(await Activity.countDocuments()).toBe(0);
	});
});

describe("an administrator suspends, restores or switches a customer", () => {
	const admin = () => person({ isAdmin: true, privilege: "agent" });
	const suspend = (a: any, id: unknown) =>
		call(controller.suspendRestoreUser, {
			...asUser(a),
			params: { user: String(id) },
		});
	const switchTo = (a: any, id: unknown, type: string) =>
		call(controller.switchUserAgentUser, {
			...asUser(a),
			params: { user: String(id) },
			query: { type },
		});

	it("suspends an active customer and then restores them, each time recorded for the administrator", async () => {
		const boss = await admin();
		const ada = await person();
		const first = await suspend(boss, ada._id);
		expect(first.status).toBe(200);
		expect(first.body.msg).toBe("User suspended");
		expect(await User.findById(ada._id)).toMatchObject({
			status: false,
			statusText: "suspended",
		});
		expect(first.body.data.password).toBeUndefined();
		expect(first.body.data.token).toBeUndefined();
		const second = await suspend(boss, ada._id);
		expect(second.body.msg).toBe("User activated");
		expect(await User.findById(ada._id)).toMatchObject({
			status: true,
			statusText: "activated",
		});
		const log = await activities(boss);
		expect(log).toHaveLength(2);
		expect(log.every((l: any) => l.isAdmin === true)).toBe(true);
	});

	it("the data returned carries the customer's wallet", async () => {
		const boss = await admin();
		const ada = await person();
		const wallet = await Wallet.create({
			user: ada._id,
			wallet_id: "1111111111",
		});
		await User.findByIdAndUpdate(ada._id, { wallet: wallet._id });
		const r = await suspend(boss, ada._id);
		expect(r.body.data.wallet).toMatchObject({ wallet_id: "1111111111" });
	});

	it("will not touch an agent, an unknown person or something that is not an id", async () => {
		const boss = await admin();
		const other = await admin();
		expect((await suspend(boss, other._id)).status).toBe(404);
		expect((await suspend(boss, new mongoose.Types.ObjectId())).status).toBe(
			404
		);
		expect((await suspend(boss, "not-an-id")).status).toBe(400);
		expect((await User.findById(other._id)).status).toBe(true);
	});

	it("switches a customer between user, reseller and topuser, and refuses any other privilege", async () => {
		const boss = await admin();
		const ada = await person();
		const ok = await switchTo(boss, ada._id, "reseller");
		expect(ok.status).toBe(200);
		expect(ok.body.msg).toBe("User switched to reseller");
		expect((await User.findById(ada._id)).privilege).toBe("reseller");
		const bad = await switchTo(boss, ada._id, "agent");
		expect(bad.status).toBe(400);
		expect(bad.body.error[0].param).toBe("privilege");
		expect((await User.findById(ada._id)).privilege).toBe("reseller");
		const other = await admin();
		expect((await switchTo(boss, other._id, "user")).status).toBe(400);
	});
});

describe("manual bank accounts (addBankManual, getBankManual, deleteBankManual)", () => {
	const add = (u: any, body: object) =>
		call(controller.addBankManual, { ...asUser(u), body });
	const bank = {
		account_number: "0123456789",
		bank_code: "058",
		bank_name: "GTB",
	};

	it("adds an account under the name the bank gives it, and lists it", async () => {
		const boss = await person({ privilege: "agent" });
		const r = await add(boss, bank);
		expect(r.status).toBe(200);
		expect(r.body.data).toMatchObject({
			account_name: "ADA TEST",
			account_number: "0123456789",
			bank_name: "GTB",
		});
		expect(String(r.body.data.user)).toBe(String(boss._id));
		const list = await call(controller.getBankManual, asUser(boss));
		expect(list.body.data).toHaveLength(1);
	});

	it("refuses the same account twice, and an account the bank cannot resolve; nothing is saved for those", async () => {
		const boss = await person({ privilege: "agent" });
		await add(boss, bank);
		const twice = await add(boss, bank);
		expect(twice.status).toBe(400);
		expect(twice.body.error[0]).toMatchObject({ param: "account_number" });
		world.paystackFails = "Could not resolve account name";
		const unknown = await add(boss, {
			...bank,
			account_number: "9999999999",
		});
		expect(unknown.status).toBe(400);
		expect(unknown.body.error[0].msg).toBe("Could not resolve account name");
		expect(await ManualAccount.countDocuments()).toBe(1);
	});

	it("removes an account by id and says which one went; an unknown or malformed id is refused", async () => {
		const boss = await person({ privilege: "agent" });
		const added = await add(boss, bank);
		const del = (id: string) =>
			call(controller.deleteBankManual, { ...asUser(boss), query: { id } });
		expect((await del("nope")).status).toBe(400);
		expect((await del(String(new mongoose.Types.ObjectId()))).status).toBe(404);
		const r = await del(added.body.data._id);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("GTB 0123456789 deleted successfully");
		expect(await ManualAccount.countDocuments()).toBe(0);
	});
});

describe("sending the e-mail code again (resendOtp)", () => {
	const resend = (email: string) =>
		call(controller.resendOtp, { body: { email } });

	it("gives a person who has not verified a new code, mailed to them", async () => {
		const ada = await person({ isEmailVerified: false, token: "OLD11" });
		const r = await resend(ada.email.toUpperCase());
		expect(r.status).toBe(200);
		const after = await User.findById(ada._id);
		expect(after.token).not.toBe("OLD11");
		expect(after.token).toMatch(/^\w{5}$/);
		expect(world.sent[0]).toMatchObject({ token: after.token });
	});

	it("refuses an unknown address, a bad address and someone already verified", async () => {
		const ada = await person();
		expect((await resend("nobody@example.test")).status).toBe(404);
		expect((await resend("nope")).status).toBe(400);
		const done = await resend(ada.email);
		expect(done.status).toBe(400);
		expect(done.body.error[0].msg).toBe("User Email already verified");
	});

	it("when the mail cannot be sent the old code stays", async () => {
		const ada = await person({ isEmailVerified: false, token: "OLD11" });
		world.failMail = "smtp down";
		const r = await resend(ada.email);
		expect(r.status).toBe(400);
		expect((await User.findById(ada._id)).token).toBe("OLD11");
	});
});
