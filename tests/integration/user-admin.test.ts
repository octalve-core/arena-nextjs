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

// ADR 0015, stage 1: what an administrator sees and does about customers (lists, totals, histories, referrals,
// registering the agent, resetting and deleting a customer) goes through repositories. Real MongoDB, real
// controller; what the database holds afterwards is what is checked.
const DB = `arena_it_user_admin_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("MONNIFY_SECRET_KEY", "");

const world = vi.hoisted(() => ({
	sent: [] as any[],
	failMail: null as null | string,
}));
vi.mock("@/server/lib/mailer", () => ({
	EmailGmail: async (details: any) => {
		if (world.failMail) throw new Error(world.failMail);
		world.sent.push(details);
	},
}));

let controller: typeof import("@/server/modules/user/user.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any,
	Wallet: any,
	Transaction: any,
	WalletHistory: any,
	Referral: any,
	Activity: any,
	Login: any;
const PASSWORD = "Passw0rd!x";
let hash: string;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/user/user.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	User = (await import("@/server/models/user.model")).default;
	Wallet = (await import("@/server/models/wallet.model")).default;
	Transaction = (await import("@/server/models/transaction.model")).default;
	WalletHistory = (await import("@/server/models/wallet-history.model"))
		.default;
	Referral = (await import("@/server/models/referral.model")).default;
	Activity = (await import("@/server/models/activity.model")).default;
	Login = (await import("@/server/models/login.model")).default;
	for (const m of [
		User,
		Wallet,
		Transaction,
		WalletHistory,
		Referral,
		Activity,
		Login,
	])
		await m.init();
	hash = await bcrypt.hash(PASSWORD, 4);
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const m of [
		User,
		Wallet,
		Transaction,
		WalletHistory,
		Referral,
		Activity,
		Login,
	])
		await m.deleteMany({});
	world.sent.length = 0;
	world.failMail = null;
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
			method: "GET",
			originalUrl: "/it",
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
		lastName: `Adm${n}`,
		email: `adm${n}@example.test`,
		telephone: `0806100${String(n).padStart(4, "0")}`,
		bvn: `7777${String(n).padStart(7, "0")}`,
		password: hash,
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `ADM${n}`,
		...overrides,
	});
};
const walletFor = async (u: any, amounts: object = {}) => {
	const w = await Wallet.create({
		user: u._id,
		wallet_id: String(u.telephone).slice(-10),
		...amounts,
	});
	await User.findByIdAndUpdate(u._id, { wallet: w._id });
	return w;
};
const as = (u: any, extra: object = {}) => ({
	user: u.toObject ? u.toObject() : u,
	...extra,
});
const boss = () => person({ privilege: "agent", isAdmin: true });

describe("the customer lists (getUsers, getAllUsers)", () => {
	it("lists customers without the agent, their password or code, with their wallets, newest first", async () => {
		const agent = await boss();
		const older = await person({ firstName: "Older" });
		await new Promise(r => setTimeout(r, 20));
		const newer = await person({ firstName: "Newer", token: "SECRET" });
		await walletFor(newer);
		const r = await call(controller.getUsers, as(agent));
		expect(r.status).toBe(200);
		expect(r.body.data.map((u: any) => u.firstName)).toEqual([
			"Newer",
			"Older",
		]);
		expect(r.body.data[0].password).toBeUndefined();
		expect(r.body.data[0].token).toBeUndefined();
		expect(r.body.data[0].wallet).toMatchObject({
			wallet_id: expect.any(String),
		});
		expect(r.body.paginate).toMatchObject({ total: 2, result: 2 });
		expect(String(older._id)).not.toBe(String(newer._id));
	});

	it("narrows by a word in the name, e-mail or telephone, in any letter case", async () => {
		const agent = await boss();
		await person({ firstName: "Chidinma", email: "c1@example.test" });
		await person({ firstName: "Bola", email: "special.mail@example.test" });
		await person({ firstName: "Tunde", telephone: "08099998888" });
		const by = async (search: string) =>
			(await call(controller.getUsers, as(agent, { query: { search } }))).body
				.data;
		expect((await by("CHIDI")).map((u: any) => u.firstName)).toEqual([
			"Chidinma",
		]);
		expect((await by("special")).map((u: any) => u.firstName)).toEqual([
			"Bola",
		]);
		expect((await by("9998888")).map((u: any) => u.firstName)).toEqual([
			"Tunde",
		]);
		expect(await by("nobody-like-this")).toEqual([]);
	});

	it("pages the list, and says how many there are in all and whether there is a next page", async () => {
		const agent = await boss();
		for (let i = 0; i < 5; i++) await person();
		const r = await call(
			controller.getUsers,
			as(agent, { query: { limit: "2", page: "2" } })
		);
		expect(r.body.data).toHaveLength(2);
		expect(r.body.paginate).toMatchObject({
			total: 5,
			page: 2,
			limit: 2,
			next: true,
			prev: true,
		});
	});

	it("is not available to the test domain or to API callers", async () => {
		const agent = await boss();
		expect(
			(await call(controller.getUsers, as(agent, { userDomain: "test" })))
				.status
		).toBe(400);
		expect(
			(await call(controller.getUsers, as(agent, { userAuth: "api" }))).status
		).toBe(400);
	});

	it("getAllUsers: everyone but the agent, with the count and the same search", async () => {
		const agent = await boss();
		await person({ firstName: "Chidinma" });
		await person({ firstName: "Bola" });
		const all = await call(controller.getAllUsers, as(agent));
		expect(all.body.result).toBe(2);
		expect(all.body.data[0].password).toBeUndefined();
		const some = await call(
			controller.getAllUsers,
			as(agent, { query: { search: "bol" } })
		);
		expect(some.body.data.map((u: any) => u.firstName)).toEqual(["Bola"]);
	});
});

describe("what customers hold in all (getUserTotalAmount)", () => {
	it("adds up every customer's wallet pockets and completed purchases, leaving out the agent and the super administrator", async () => {
		const agent = await boss();
		const sup = await person({ privilege: "superadmin" });
		await walletFor(agent, { available: 1000000 });
		await walletFor(sup, { available: 1000000 });
		const a = await person();
		const b = await person();
		await walletFor(a, {
			available: 100,
			bonus: 10,
			commission: 5,
			referral: 1,
		});
		await walletFor(b, {
			available: 200,
			bonus: 20,
			commission: 6,
			referral: 2,
		});
		await person(); // no wallet: counted as nothing
		const tx = (user: any, amount: number, status: boolean) =>
			Transaction.create({
				user: user._id,
				reference: `r-${Math.random()}`,
				amount,
				status,
			});
		await tx(a, 50, true);
		await tx(a, 70, true);
		await tx(a, 999, false); // not completed
		await tx(b, 30, true);
		const r = await call(controller.getUserTotalAmount, as(agent));
		expect(r.status).toBe(200);
		expect(r.body).toEqual({
			wallet: 300,
			bonus: 30,
			commission: 11,
			referral: 3,
			transactions: 150,
		});
	});

	it("leaves the purchases out when asked to (notransact)", async () => {
		const agent = await boss();
		const a = await person();
		await walletFor(a, { available: 100 });
		await Transaction.create({
			user: a._id,
			reference: "r-1",
			amount: 50,
			status: true,
		});
		const r = await call(
			controller.getUserTotalAmount,
			as(agent, { query: { notransact: "1" } })
		);
		expect(r.body).toMatchObject({ wallet: 100, transactions: 0 });
	});
});

describe("one customer's history (getUsersWalletPurchase)", () => {
	const history = (agent: any, user: unknown, type: string) =>
		call(
			controller.getUsersWalletPurchase,
			as(agent, { params: { user: String(user) }, query: { type } })
		);

	it("purchases: that person's, newest first, with who they are", async () => {
		const agent = await boss();
		const a = await person({ firstName: "Ada" });
		const b = await person();
		await Transaction.create({ user: a._id, reference: "old", amount: 1 });
		await new Promise(r => setTimeout(r, 20));
		await Transaction.create({ user: a._id, reference: "new", amount: 2 });
		await Transaction.create({ user: b._id, reference: "other", amount: 3 });
		const r = await history(agent, a._id, "purchase");
		expect(r.status).toBe(200);
		expect(r.body.data.map((t: any) => t.reference)).toEqual(["new", "old"]);
		expect(r.body.data[0].user).toMatchObject({ firstName: "Ada" });
		expect(r.body.data[0].user.password).toBeUndefined();
		expect(r.body.msg).toContain(a.lastName);
	});

	it("wallet: only that person's wallet top-ups", async () => {
		const agent = await boss();
		const a = await person();
		await WalletHistory.create({ user: a._id, title: "wallet" });
		await WalletHistory.create({ user: a._id, title: "bonus" });
		const r = await history(agent, a._id, "wallet");
		expect(r.body.data).toHaveLength(1);
		expect(r.body.data[0].title).toBe("wallet");
	});

	it("refuses an unknown kind, something that is not an id, an unknown person and the agent", async () => {
		const agent = await boss();
		const a = await person();
		expect((await history(agent, a._id, "bogus")).status).toBe(400);
		expect((await history(agent, "nope", "wallet")).status).toBe(400);
		expect(
			(await history(agent, new mongoose.Types.ObjectId(), "wallet")).status
		).toBe(404);
		expect((await history(agent, agent._id, "wallet")).status).toBe(404);
	});
});

describe("referrals (getReferrals)", () => {
	it("shows a person the people they brought in, with names, and an administrator can ask for everyone's", async () => {
		const agent = await boss();
		const sponsor = await person({ firstName: "Sponsor" });
		const other = await person({ firstName: "Other" });
		const kid1 = await person({ firstName: "Kid1" });
		const kid2 = await person({ firstName: "Kid2" });
		await Referral.create({ user: kid1._id, referee: sponsor._id });
		await Referral.create({ user: kid2._id, referee: other._id });
		const mine = await call(controller.getReferrals, as(sponsor));
		expect(mine.body.data).toHaveLength(1);
		expect(mine.body.data[0].user).toMatchObject({ firstName: "Kid1" });
		expect(mine.body.data[0].referee).toMatchObject({ firstName: "Sponsor" });
		expect(mine.body.paginate.total).toBe(1);
		const all = await call(
			controller.getReferrals,
			as(agent, { query: { allCases: "1" } })
		);
		expect(all.body.data).toHaveLength(2);
		// someone who does not see every record cannot ask for them
		const sneaky = await call(
			controller.getReferrals,
			as(sponsor, { query: { allCases: "1" } })
		);
		expect(sneaky.body.data).toHaveLength(1);
	});
});

describe("registering the agent (RegisterAgent)", () => {
	const body = {
		firstName: "Ngozi",
		lastName: "Owner",
		email: "owner@example.test",
		telephone: "08061112222",
	};
	const register = (b: object = body) =>
		call(controller.RegisterAgent, { body: b });

	it("saves an agent who has to confirm the e-mail code, opens their wallet and mails the code", async () => {
		const r = await register();
		expect(r.status).toBe(201);
		const agent = await User.findOne({ email: body.email });
		expect(agent).toMatchObject({ privilege: "agent", firstName: "Ngozi" });
		expect(agent.token).toMatch(/^\w{5}$/);
		expect(agent.password.length).toBeGreaterThan(20); // a random placeholder, never shown
		expect(await Wallet.countDocuments({ user: agent._id })).toBe(1);
		expect(world.sent[0]).toMatchObject({
			email: body.email,
			token: agent.token,
		});
	});

	it("refuses a second agent, and an e-mail or telephone number already in use", async () => {
		await person({ email: body.email, telephone: body.telephone });
		const clash = await register();
		expect(clash.status).toBe(400);
		expect(clash.body.error.map((e: any) => e.msg)).toEqual(
			expect.arrayContaining(["Email exist", "Telephone number exist"])
		);
		await User.deleteMany({});
		expect((await register()).status).toBe(201);
		const second = await register({
			...body,
			email: "x@example.test",
			telephone: "08063334444",
		});
		expect(second.status).toBe(400);
		expect(second.body.error[0].msg).toMatch(/already has an active agent/);
		expect(await User.countDocuments({ privilege: "agent" })).toBe(1);
	});

	it("when the mail cannot be sent the agent and the wallet are taken away again", async () => {
		world.failMail = "smtp down";
		const r = await register();
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("smtp down");
		expect(await User.countDocuments()).toBe(0);
		expect(await Wallet.countDocuments()).toBe(0);
	});
});

describe("resetting something for a customer (resetActivities)", () => {
	const reset = (agent: any, user: unknown, type: string, body: object = {}) =>
		call(
			controller.resetActivities,
			as(agent, { params: { user: String(user) }, query: { type }, body })
		);

	it("login: forgets the failed attempts and any suspension, and records it for the administrator", async () => {
		const agent = await boss();
		const a = await person();
		await Login.create({ user: a._id, attempt: 5, status: false });
		const r = await reset(agent, a._id, "login");
		expect(r.status).toBe(200);
		expect(await Login.countDocuments({ user: a._id })).toBe(0);
		const [log] = await Activity.find({ user: agent._id });
		expect(log).toMatchObject({ isAdmin: true });
		expect(log.message).toContain("Login deactivation");
	});

	it("wallet: clears the pin", async () => {
		const agent = await boss();
		const a = await person();
		await walletFor(a, { wallet_pin: "hashed-pin" });
		const r = await reset(agent, a._id, "wallet");
		expect(r.status).toBe(200);
		expect((await Wallet.findOne({ user: a._id })).wallet_pin).toBe("");
	});

	it("password: a new one is made, mailed to the customer and saved; the customer can use it", async () => {
		const agent = await boss();
		const a = await person();
		const r = await reset(agent, a._id, "password");
		expect(r.status).toBe(200);
		const sent = world.sent.find(m => m.type === "login");
		expect(sent).toMatchObject({ email: a.email });
		const after = await User.findById(a._id);
		expect(await bcrypt.compare(sent.password, after.password)).toBe(true);
		expect(r.body.data.password).toBeUndefined();
	});

	it("password: when the mail cannot be sent the old password stays", async () => {
		const agent = await boss();
		const a = await person();
		world.failMail = "smtp down";
		const r = await reset(agent, a._id, "password");
		expect(r.status).toBe(400);
		expect((await User.findById(a._id)).password).toBe(a.password);
	});

	it("details: changes the telephone and the e-mail (lower case); refuses ones other people have, and bad forms", async () => {
		const agent = await boss();
		const a = await person();
		const taken = await person();
		const ok = await reset(agent, a._id, "details", {
			telephone: "08077776666",
			email: "New.Mail@Example.test",
		});
		expect(ok.status).toBe(200);
		expect(await User.findById(a._id)).toMatchObject({
			telephone: "08077776666",
			email: "new.mail@example.test",
		});
		const phoneTaken = await reset(agent, a._id, "details", {
			telephone: taken.telephone,
		});
		expect(phoneTaken.body.error[0].msg).toBe("Telephone number exist");
		const mailTaken = await reset(agent, a._id, "details", {
			email: taken.email,
		});
		expect(mailTaken.body.error[0].msg).toBe("Email exist");
		const shortPhone = await reset(agent, a._id, "details", {
			telephone: "0807",
		});
		expect(shortPhone.status).toBe(400);
		expect(
			(await reset(agent, a._id, "details", { email: "nope" })).status
		).toBe(400);
		// the person's own number given again is not a clash
		expect(
			(await reset(agent, a._id, "details", { telephone: "08077776666" }))
				.status
		).toBe(200);
	});

	it("refuses an unknown kind, something that is not an id and an unknown person", async () => {
		const agent = await boss();
		const a = await person();
		expect((await reset(agent, a._id, "bogus")).status).toBe(400);
		expect((await reset(agent, "nope", "login")).status).toBe(400);
		expect(
			(await reset(agent, new mongoose.Types.ObjectId(), "login")).status
		).toBe(400);
	});
});

describe("deleting a customer (deleteUser)", () => {
	const del = (agent: any, user: unknown) =>
		call(controller.deleteUser, as(agent, { params: { user: String(user) } }));

	it("removes the person and their wallet, and keeps a record of who they were", async () => {
		const agent = await boss();
		const a = await person({ firstName: "Gone" });
		await walletFor(a);
		const r = await del(agent, a._id);
		expect(r.status).toBe(200);
		expect(await User.findById(a._id)).toBeNull();
		expect(await Wallet.countDocuments({ user: a._id })).toBe(0);
		const [log] = await Activity.find({ user: agent._id });
		expect(log).toMatchObject({ isAdmin: true });
		expect(log.message).toContain("deleted user");
		expect(log.data).toMatchObject({ firstName: "Gone", email: a.email });
		// ISS-0050: the record of a deletion never keeps the password hash or the e-mail code
		expect(log.data.password).toBeUndefined();
		expect(log.data.token).toBeUndefined();
	});

	it("will not delete an agent or a super administrator, an unknown person or something that is not an id", async () => {
		const agent = await boss();
		const sup = await person({ privilege: "superadmin" });
		expect((await del(agent, agent._id)).status).toBe(400);
		expect((await del(agent, sup._id)).status).toBe(400);
		expect((await del(agent, new mongoose.Types.ObjectId())).status).toBe(400);
		expect((await del(agent, "nope")).status).toBe(400);
		expect(await User.countDocuments()).toBe(2);
	});
});
