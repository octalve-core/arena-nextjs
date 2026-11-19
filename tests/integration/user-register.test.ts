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

// ADR 0015, stage 1: registering, confirming the e-mail code, resetting a password and saving a BVN go through
// repositories. Run against a real MongoDB through the real controller; what the database holds afterwards is
// what is checked. Only the mail transport is replaced (nothing is sent).
const DB = `arena_it_user_register_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("ADMIN_NOTIFY_EXCLUDE", "quiet@example.test");
vi.stubEnv("MONNIFY_SECRET_KEY", "");

const mail = vi.hoisted(() => ({
	sent: [] as any[],
	failWith: null as null | string,
}));
vi.mock("@/server/lib/mailer", () => ({
	EmailGmail: async (details: any) => {
		if (mail.failWith) throw new Error(mail.failWith);
		mail.sent.push(details);
	},
}));

let controller: typeof import("@/server/modules/user/user.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any, UseCase: any, Wallet: any, Referral: any, Activity: any;
const PASSWORD = "Passw0rd!x";

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/user/user.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	User = (await import("@/server/models/user.model")).default;
	UseCase = (await import("@/server/models/use-case.model")).default;
	Wallet = (await import("@/server/models/wallet.model")).default;
	Referral = (await import("@/server/models/referral.model")).default;
	Activity = (await import("@/server/models/activity.model")).default;
	for (const model of [User, UseCase, Wallet, Referral, Activity])
		await model.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const model of [User, UseCase, Wallet, Referral, Activity])
		await model.deleteMany({});
	mail.sent.length = 0;
	mail.failWith = null;
});

const call = async (
	handler: (req: any, res: any) => Promise<unknown>,
	req: Record<string, unknown>
) => {
	const res = new ApiResponse();
	await handler(
		{
			body: {},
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
const details = (overrides: object = {}) => {
	n += 1;
	return {
		firstName: "Ada",
		lastName: `Test${n}`,
		email: `Ada${n}@Example.test`,
		telephone: `0803100${String(n).padStart(4, "0")}`,
		bvn: `4444${String(n).padStart(7, "0")}`,
		dateOfBirth: "1990-01-01",
		password: PASSWORD,
		...overrides,
	};
};
const register = (body: object) => call(controller.RegisterUser, { body });
const setUseCase = (patch: object) =>
	UseCase.create({
		registration: "enable",
		otpRegistration: "enable",
		...patch,
	});
const person = async (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Bo",
		lastName: `Seed${n}`,
		email: `bo${n}@example.test`,
		telephone: `0804100${String(n).padStart(4, "0")}`,
		bvn: `5555${String(n).padStart(7, "0")}`,
		password: await bcrypt.hash(PASSWORD, 4),
		privilege: "user",
		referralCode: `SEED${n}`,
		...overrides,
	});
};

describe("registering (RegisterUser)", () => {
	it("makes the use case with its defaults when there is none, and then asks for the e-mail code", async () => {
		const r = await register(details());
		expect(r.status).toBe(201);
		expect(r.body.data).toBe("enable");
		const made = await UseCase.find();
		expect(made).toHaveLength(1);
		expect(made[0]).toMatchObject({
			registration: "enable",
			otpRegistration: "enable",
		});
	});

	it("is refused while registration is switched off, and nobody is saved", async () => {
		await setUseCase({ registration: "disable" });
		const r = await register(details());
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({ param: "registration" });
		expect(await User.countDocuments()).toBe(0);
	});

	it("with the e-mail code on: saves an unverified person with a code, mails the code, opens no wallet", async () => {
		await setUseCase({ otpRegistration: "enable" });
		const body = details({ telephone: "+234 803 200 0001" });
		const r = await register(body);
		expect(r.status).toBe(201);
		expect(r.body.msg).toContain("please visit your mail");
		const ada = await User.findOne({ lastName: body.lastName });
		expect(ada).toMatchObject({
			email: body.email.toLowerCase(), // any letter case in, lower case kept
			telephone: "08032000001", // +234 form becomes the local one
			bvn: body.bvn,
			isEmailVerified: false,
		});
		expect(ada.token).toMatch(/^\w{5}$/);
		expect(ada.referralCode).toMatch(/^[A-Z0-9]{5}$/);
		expect(await bcrypt.compare(PASSWORD, ada.password)).toBe(true);
		expect(await Wallet.countDocuments()).toBe(0);
		const toPerson = mail.sent.find(m => m.email === ada.email);
		expect(toPerson).toMatchObject({ token: ada.token });
	});

	it("with the e-mail code off: the person is active and verified at once, with a wallet, and no code", async () => {
		await setUseCase({ otpRegistration: "disable" });
		const body = details();
		const r = await register(body);
		expect(r.status).toBe(201);
		expect(r.body.msg).toContain("please login to continue");
		const ada = await User.findOne({ lastName: body.lastName });
		expect(ada).toMatchObject({
			isEmailVerified: true,
			status: true,
			statusText: "activated",
			case: "direct",
		});
		expect(ada.token ?? "").toBe("");
		const wallet = await Wallet.findOne({ user: ada._id });
		expect(wallet).toBeTruthy();
		expect(wallet.wallet_id).toBe(body.telephone.slice(-10));
	});

	it("refuses an e-mail, a BVN or a telephone number that is already taken, and says which", async () => {
		await setUseCase({});
		const first = details();
		expect((await register(first)).status).toBe(201);
		const again = await register(
			details({
				email: first.email.toUpperCase(),
				bvn: first.bvn.replace(/(\d{4})(\d{3})/, "$1 $2"), // spaces are ignored
				telephone: first.telephone,
			})
		);
		expect(again.status).toBe(400);
		const said = again.body.error.map((e: any) => e.msg);
		expect(said).toEqual(
			expect.arrayContaining([
				"Email exist",
				"BVN already exist",
				"Telephone number exist",
			])
		);
		expect(await User.countDocuments()).toBe(1);
	});

	it("refuses a weak password and a telephone number that is not Nigerian", async () => {
		await setUseCase({});
		const r = await register(details({ password: "short", telephone: "123" }));
		expect(r.status).toBe(400);
		const params = r.body.error.map((e: any) => e.param);
		expect(params).toEqual(expect.arrayContaining(["password", "telephone"]));
		expect(await User.countDocuments()).toBe(0);
	});

	it("records who referred the person when the code is real, and ignores a code nobody has", async () => {
		await setUseCase({});
		const sponsor = await person({ referralCode: "FRIEND" });
		const withCode = details();
		await register({ ...withCode, referral: "friend" }); // any letter case
		const bob = await User.findOne({ lastName: withCode.lastName });
		const links = await Referral.find();
		expect(links).toHaveLength(1);
		expect(String(links[0].user)).toBe(String(bob._id));
		expect(String(links[0].referee)).toBe(String(sponsor._id));

		const unknown = await register({ ...details(), referral: "NOBODY" });
		expect(unknown.status).toBe(201);
		expect(await Referral.countDocuments()).toBe(1);
	});

	it("tells the administrators a person registered, except the ones who asked not to be told", async () => {
		await setUseCase({});
		await person({ isAdmin: true, email: "chief@example.test" });
		await person({ isAdmin: true, email: "quiet@example.test" });
		await person({ email: "plain@example.test" });
		const body = details();
		await register(body);
		const notice = mail.sent.find(m => m.type === "new_reg_user");
		expect(notice.email).toEqual(["chief@example.test"]);
	});

	it("when the mail cannot be sent the new person is removed again and the reason is given", async () => {
		await setUseCase({ otpRegistration: "enable" });
		mail.failWith = "smtp down";
		const body = details();
		const r = await register(body);
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({ msg: "smtp down", param: "mail" });
		expect(await User.countDocuments({ lastName: body.lastName })).toBe(0);
	});

	it("two people never get the same code or referral code", async () => {
		await setUseCase({});
		for (let i = 0; i < 6; i++) await register(details());
		const all = await User.find();
		expect(new Set(all.map((u: any) => u.token)).size).toBe(6);
		expect(new Set(all.map((u: any) => u.referralCode)).size).toBe(6);
	});
});

describe("confirming the e-mail code (confirmEmail2)", () => {
	const confirm = (otp: string) =>
		call(controller.confirmEmail2, { body: { otp } });
	const waiting = (overrides: object = {}) =>
		person({
			token: "ABC12",
			isEmailVerified: false,
			status: false,
			statusText: "pending",
			...overrides,
		});

	it("refuses a code nobody holds", async () => {
		await waiting();
		const r = await confirm("WRONG");
		expect(r.status).toBe(404);
		expect(r.body.error[0]).toMatchObject({ msg: "Invalid otp", param: "otp" });
	});

	it("activates the person: verified, code used up, password kept, wallet opened and linked", async () => {
		const ada = await waiting();
		const r = await confirm("ABC12");
		expect(r.status).toBe(200);
		expect(r.body.msg).toContain("you can now enjoy the service");
		const after = await User.findById(ada._id);
		expect(after).toMatchObject({
			isEmailVerified: true,
			token: "",
			status: true,
			statusText: "activated",
			password: ada.password,
		});
		const wallet = await Wallet.findOne({ user: ada._id });
		expect(wallet).toBeTruthy();
		expect(String(after.wallet)).toBe(String(wallet._id));
		expect(wallet.wallet_id).toBe(ada.telephone.slice(-10));
	});

	it("uses the wallet the person already has instead of opening a second one (ISS-0020)", async () => {
		const ada = await waiting();
		const existing = await Wallet.create({
			user: ada._id,
			wallet_id: "9999999999",
		});
		const r = await confirm("ABC12");
		expect(r.status).toBe(200);
		expect(await Wallet.countDocuments({ user: ada._id })).toBe(1);
		expect(String((await User.findById(ada._id)).wallet)).toBe(
			String(existing._id)
		);
	});

	it("an agent gets a new password, mailed with the login details, and the old one stops working", async () => {
		const ada = await waiting({ privilege: "agent" });
		const r = await confirm("ABC12");
		expect(r.status).toBe(200);
		expect(r.body.msg).toContain("visit your mail");
		const sent = mail.sent.find(m => m.type === "login");
		expect(sent.password).toMatch(/^@Pass/);
		const after = await User.findById(ada._id);
		expect(await bcrypt.compare(sent.password, after.password)).toBe(true);
		expect(await bcrypt.compare(PASSWORD, after.password)).toBe(false);
	});

	it("an agent whose login mail cannot be sent goes back to waiting for the code, with the old password", async () => {
		const ada = await waiting({ privilege: "agent" });
		mail.failWith = "smtp down";
		const r = await confirm("ABC12");
		expect(r.status).toBe(400);
		const after = await User.findById(ada._id);
		expect(after).toMatchObject({
			isEmailVerified: false,
			token: "ABC12",
			status: false,
			statusText: "pending",
			password: ada.password,
		});
	});
});

describe("resetting a password (resetPasswordUser, validateResetOtp)", () => {
	const ask = (email: string) =>
		call(controller.resetPasswordUser, { body: { email } });
	const reset = (otp: string, password: string) =>
		call(controller.validateResetOtp, { body: { otp, password } });

	it("asks about an address nobody has: refused", async () => {
		const r = await ask("nobody@example.test");
		expect(r.status).toBe(404);
		expect(r.body.error[0]).toMatchObject({
			msg: "User does not exist",
			param: "email",
		});
	});

	it("refuses something that is not an e-mail address", async () => {
		const r = await ask("not-an-email");
		expect(r.status).toBe(400);
		expect(r.body.error[0].param).toBe("email");
	});

	it("sends a code, keeps it on the person and marks them as resetting", async () => {
		const ada = await person();
		const r = await ask(ada.email);
		expect(r.status).toBe(200);
		const after = await User.findById(ada._id);
		expect(after.isToReset).toBe(true);
		expect(after.token).toMatch(/^\w{5}$/);
		expect(mail.sent[0]).toMatchObject({
			email: ada.email,
			token: after.token,
			type: "reset",
		});
	});

	it("when the mail cannot be sent no code is kept", async () => {
		const ada = await person();
		mail.failWith = "smtp down";
		const r = await ask(ada.email);
		expect(r.status).toBe(400);
		const after = await User.findById(ada._id);
		expect(after.isToReset).toBeFalsy();
		expect(after.token ?? "").toBe("");
	});

	it("the right code and a new password: the password changes, the code is used up, the reset is recorded", async () => {
		const ada = await person({ token: "RST99", isToReset: true });
		const r = await reset("RST99", "N3w-Passw0rd!");
		expect(r.status).toBe(200);
		const after = await User.findById(ada._id);
		expect(await bcrypt.compare("N3w-Passw0rd!", after.password)).toBe(true);
		expect(after).toMatchObject({
			token: "",
			isToReset: false,
		});
		const activity = await Activity.findOne({ user: ada._id });
		expect(activity).toMatchObject({ message: "Password reset" });
	});

	it("refuses a code nobody holds, a weak password and the old password again; nothing changes", async () => {
		const ada = await person({ token: "RST99", isToReset: true });
		expect((await reset("NOPE0", "N3w-Passw0rd!")).status).toBe(404);
		const weak = await reset("RST99", "short");
		expect(weak.status).toBe(400);
		expect(weak.body.error[0].param).toBe("password");
		const same = await reset("RST99", PASSWORD);
		expect(same.status).toBe(400);
		expect(same.body.error[0].msg).toMatch(/cannot be the same/);
		const after = await User.findById(ada._id);
		expect(after.password).toBe(ada.password);
		expect(after.token).toBe("RST99");
		expect(await Activity.countDocuments()).toBe(0);
	});
});

describe("saving a BVN (updateBvn)", () => {
	const save = (ada: any, bvn: string, extra = {}) =>
		call(controller.updateBvn, {
			user: { _id: ada._id },
			body: { bvn },
			...extra,
		});

	it("is not available to API callers, and wants 11 digits", async () => {
		const ada = await person();
		expect((await save(ada, "12345678901", { userAuth: "api" })).status).toBe(
			400
		);
		const short = await save(ada, "123");
		expect(short.status).toBe(400);
		expect(short.body).toMatchObject({ msg: "BVN must be 11 digits" });
	});

	it("saves it with the spaces taken out, and saving your own again is fine", async () => {
		const ada = await person();
		expect((await save(ada, "1234 5678 901")).status).toBe(200);
		expect((await User.findById(ada._id)).bvn).toBe("12345678901");
		expect((await save(ada, "12345678901")).status).toBe(200);
	});

	it("refuses a BVN somebody else has", async () => {
		const ada = await person();
		const bo = await person({ bvn: "12345678901" });
		const r = await save(ada, "12345678901");
		expect(r.status).toBe(400);
		expect(r.body).toMatchObject({ msg: "Bvn already exist", param: "bvn" });
		expect((await User.findById(bo._id)).bvn).toBe("12345678901");
		expect((await User.findById(ada._id)).bvn).not.toBe("12345678901");
	});
});
