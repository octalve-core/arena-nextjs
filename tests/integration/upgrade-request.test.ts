import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import mongoose from "mongoose";

// ADR 0015, stage 1: a customer's request to become a reseller or top user is read and written through
// repositories. These tests drive the real controllers against a real MongoDB, and were written (and passed)
// BEFORE the move. (Answering a request is the service's job and is tested in unit-of-work.test.ts.)
const DB = `arena_it_upgrade_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");

let controller: typeof import("@/server/modules/upgrade/upgrade.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any, Wallet: any, Request: any, UseCase: any, Notification: any;
const models = () => [User, Wallet, Request, UseCase, Notification];

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/upgrade/upgrade.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	User = (await import("@/server/models/user.model")).default;
	Wallet = (await import("@/server/models/wallet.model")).default;
	Request = (await import("@/server/models/become-agent.model")).default;
	UseCase = (await import("@/server/models/use-case.model")).default;
	Notification = (await import("@/server/models/notification.model")).default;
	for (const m of models()) await m.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const m of models()) await m.deleteMany({});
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
const person = (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Up",
		lastName: `Person${n}`,
		email: `up${n}@example.test`,
		telephone: `0807600${String(n).padStart(4, "0")}`,
		bvn: `4444${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		privilege: "user",
		referralCode: `UP${n}`,
		...overrides,
	});
};
const as = (u: any) => ({ user: u.toObject() });
const wallet = (u: any, available = 5000) =>
	Wallet.create({ user: u._id, wallet_id: `W-${u.telephone}`, available });
const apply = (who: any, body: object) =>
	call(controller.becomeAnAgentTopUser, {
		...as(who),
		method: "POST",
		body: {
			businessName: "Ada Stores",
			stateOfResidence: "Lagos",
			privilege: "reseller",
			...body,
		},
	});

describe("asking to become a reseller or top user (becomeAnAgentTopUser)", () => {
	it("only knows reseller and topuser", async () => {
		const ada = await person();
		const r = await apply(ada, { privilege: "agent" });
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			msg: "Invalid privilege type",
			param: "privilege",
			suggestions: ["reseller", "topuser"],
		});
	});

	it("needs a wallet", async () => {
		const ada = await person();
		await UseCase.create({});
		const r = await apply(ada, {});
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			msg: "This service is currently unavailable, please try again later",
			param: "wallet",
		});
	});

	it("is closed when the agent has not switched that upgrade on (or has set nothing up at all)", async () => {
		const ada = await person();
		await wallet(ada);
		let r = await apply(ada, {});
		expect(r.body.error[0].param).toBe("usecase"); // no use-case document
		await UseCase.create({
			resellerUpgrade: "disable",
			topuserUpgrade: "enable",
		});
		r = await apply(ada, { privilege: "reseller" });
		expect(r.body.error[0].param).toBe("usecase");
		r = await apply(ada, { privilege: "topuser" });
		expect(r.status).toBe(201);
	});

	it("says what the fee is and what the wallet holds when the money is not enough", async () => {
		const ada = await person();
		await wallet(ada, 250.5);
		await UseCase.create({ resellerUpgradeFee: 1000, topuserUpgradeFee: 2000 });
		let r = await apply(ada, { privilege: "reseller" });
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			msg: "You currently do not have sufficient wallet fund to proceed. Wallet: NGN 250.50; Fee: NGN 1,000.00",
			param: "wallet",
		});
		r = await apply(ada, { privilege: "topuser" });
		expect(r.body.error[0].msg).toBe(
			"You currently do not have sufficient wallet fund to proceed. Wallet: NGN 250.50; Fee: NGN 2,000.00"
		);
		expect(await Request.countDocuments()).toBe(0);
	});

	it("refuses an upgrade to the level the person already has", async () => {
		await UseCase.create({});
		for (const level of ["reseller", "topuser"]) {
			const who = await person({ privilege: level });
			await wallet(who);
			const r = await apply(who, { privilege: level });
			expect(r.status).toBe(400);
			expect(r.body.error[0]).toMatchObject({
				msg: "You cannot upgrade to a state you already are",
				param: "privilege",
			});
		}
	});

	it("refuses a second request while the person's own is unanswered, but not because of someone else's", async () => {
		await UseCase.create({});
		const ada = await person();
		const bo = await person();
		await wallet(ada);
		await wallet(bo);
		expect((await apply(bo, { businessName: "Bo Ltd" })).status).toBe(201);
		const first = await apply(ada, {});
		expect(first.status).toBe(201);
		const again = await apply(ada, { businessName: "Another" });
		expect(again.status).toBe(400);
		expect(again.body.error[0]).toMatchObject({
			msg: "You have a pending reqeust, please be patience for a response",
			param: "request",
		});
		// a request for the other level is a different request
		const other = await apply(ada, {
			privilege: "topuser",
			businessName: "Another",
		});
		expect(other.status).toBe(201);
		// an answered one does not block a new one
		await Request.updateMany(
			{ user: ada._id },
			{ status: true, statusText: "declined" }
		);
		expect((await apply(ada, { businessName: "Third" })).status).toBe(201);
	});

	it("refuses a business name an approved request already holds (not a pending or declined one)", async () => {
		await UseCase.create({});
		const ada = await person();
		const bo = await person();
		await wallet(ada);
		await Request.create({
			user: bo._id,
			businessName: "Ada Stores",
			stateOfResidence: "Lagos",
			privilege: "reseller",
			status: true,
			statusText: "declined",
		});
		expect((await apply(ada, {})).status).toBe(201);
		await Request.deleteMany({});
		await Request.create({
			user: bo._id,
			businessName: "Ada Stores",
			stateOfResidence: "Lagos",
			privilege: "topuser",
			status: true,
			statusText: "approved",
		});
		const r = await apply(ada, {});
		expect(r.status).toBe(400);
		expect(r.body.error).toEqual([
			{ msg: "Business name exist", param: "businessName" },
		]);
	});

	it("only the SAME business name is refused: an approved request under another name, or one not marked answered, does not stand in the way", async () => {
		await UseCase.create({});
		const ada = await person();
		const bo = await person();
		await wallet(ada);
		await Request.create({
			user: bo._id,
			businessName: "Someone Else Ltd",
			stateOfResidence: "Lagos",
			privilege: "reseller",
			status: true,
			statusText: "approved",
		});
		await Request.create({
			user: bo._id,
			businessName: "Ada Stores",
			stateOfResidence: "Lagos",
			privilege: "topuser",
			status: false,
			statusText: "approved",
		});
		const r = await apply(ada, {});
		expect(r.status).toBe(201);
	});

	it("records the request, and tells every agent about it", async () => {
		await UseCase.create({});
		const boss = await person({ privilege: "agent", isAdmin: true });
		const boss2 = await person({ privilege: "agent", isAdmin: true });
		const ada = await person({ firstName: "Ada", lastName: "Obi" });
		await wallet(ada);
		const r = await apply(ada, {});
		expect(r.status).toBe(201);
		expect(r.body.msg).toBe(
			"Request to be a reseller submitted for processing"
		);
		const saved = await Request.findOne({}).lean();
		expect(saved).toMatchObject({
			businessName: "Ada Stores",
			stateOfResidence: "Lagos",
			privilege: "reseller",
			status: false,
			statusText: "pending",
		});
		expect(String(saved.user)).toBe(String(ada._id));
		const told = await Notification.findOne({}).lean();
		expect(told.message).toBe(
			"Obi Ada of privilege:user submitted a request to become a reseller"
		);
		expect(told.priority).toBe(true);
		expect(String(told.user)).toBe(String(ada._id));
		expect(told.recipients.map(String).sort()).toEqual(
			[String(boss._id), String(boss2._id)].sort()
		);
	});
});

describe("the agent's list of requests (getBecomeAnAgentTopUser)", () => {
	it("lists every request, answered or not, with who asked", async () => {
		const ada = await person({ firstName: "Ada", lastName: "Obi" });
		const bo = await person({ firstName: "Bo", lastName: "Lee" });
		await Request.create([
			{
				user: ada._id,
				businessName: "A",
				stateOfResidence: "Lagos",
				privilege: "reseller",
			},
			{
				user: bo._id,
				businessName: "B",
				stateOfResidence: "Abuja",
				privilege: "topuser",
				status: true,
				statusText: "approved",
			},
		]);
		const boss = await person({ privilege: "agent", isAdmin: true });
		const r = await call(controller.getBecomeAnAgentTopUser, as(boss));
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Data successfully retrieved");
		expect(r.body.data).toHaveLength(2);
		const a = r.body.data.find((x: any) => x.businessName === "A");
		expect(a.user).toMatchObject({
			firstName: "Ada",
			lastName: "Obi",
			email: ada.email,
			privilege: "user",
		});
		expect(Object.keys(a.user).sort()).toEqual(
			["_id", "email", "firstName", "lastName", "privilege"].sort()
		);
	});
});

describe("the agent's decision is a notice from an agent (ISS-0048)", () => {
	it("declining a request tells the customer, marked as sent by an agent", async () => {
		await UseCase.create({});
		const boss = await person({ privilege: "agent", isAdmin: true });
		const ada = await person();
		await wallet(ada);
		const req = await Request.create({
			user: ada._id,
			businessName: "Ada Stores",
			stateOfResidence: "Lagos",
			privilege: "reseller",
		});
		const r = await call(controller.declineBecomeAnAgentTopUser, {
			...as(boss),
			method: "POST",
			params: { id: String(req._id) },
			body: { reason: "incomplete details" },
		});
		expect(r.status).toBe(200);
		const told = await Notification.findOne({}).lean();
		expect(told).toMatchObject({ fromAdmin: true, priority: true });
		expect(told.recipients.map(String)).toEqual([String(ada._id)]);
		expect(String(told.user)).toBe(String(boss._id));
	});
});
