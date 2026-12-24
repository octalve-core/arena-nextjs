import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { dataModel } from "../support/data";
import { ObjectId } from "../support/object-id";

// ADR 0015, stage 1: the airtime-to-cash conversions and the numbers customers send airtime to are read and
// changed through repositories. These tests drive the real controllers against a real MongoDB, and were
// written (and passed) BEFORE the move. (Completing a conversion is the service's job: unit-of-work.test.ts.)
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("AGENT_ACCOUNT_NAME", "Arena Test");

let controller: typeof import("@/server/modules/airtime/airtime-converter.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any, Conversion: any, Number_: any, UseCase: any, Notification: any;
const models = () => [User, Conversion, Number_, UseCase, Notification];

beforeAll(async () => {
	controller =
		await import("@/server/modules/airtime/airtime-converter.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	User = await dataModel("user");
	Conversion = await dataModel("airtime-converter");
	Number_ = await dataModel("conversion-number");
	UseCase = await dataModel("use-case");
	Notification = await dataModel("notification");
	for (const m of models()) await m.init();
});
afterAll(async () => {});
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
		firstName: "Conv",
		lastName: `Person${n}`,
		email: `conv${n}@example.test`,
		telephone: `0807700${String(n).padStart(4, "0")}`,
		bvn: `3333${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		privilege: "user",
		referralCode: `CV${n}`,
		...overrides,
	});
};
const agent = () => person({ privilege: "agent", isAdmin: true });
const as = (u: any, extra: object = {}) => ({ user: u.toObject(), ...extra });
const oid = () => String(new ObjectId());
let seq = 0;
const conversion = (u: any, extra: object = {}) => {
	seq += 1;
	return Conversion.create({
		user: u._id,
		reference: `ref-${seq}`,
		item_id: `ITEM|${seq}|${Math.random()}`,
		network: "MTN",
		amount: 1000,
		returnAmount: 800,
		...extra,
	});
};
const channel = (extra: object = {}) =>
	Number_.create({
		network: "MTN",
		telephone: "08011112222",
		percentage: "80",
		...extra,
	});

describe("the conversions list (getConverterHistory)", () => {
	const list = (who: any, extra: object = {}) =>
		call(controller.getConverterHistory, { ...as(who), ...extra });

	it("is not available on the test channel", async () => {
		const ada = await person();
		const r = await list(ada, { userDomain: "test" });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe(
			"This service not available for test channel"
		);
	});

	it("a customer sees their own, newest first, with who asked; an agent sees everyone's", async () => {
		const ada = await person();
		const bo = await person();
		const boss = await agent();
		const old = await conversion(ada, { createdAt: new Date("2024-01-01") });
		const recent = await conversion(ada, { createdAt: new Date("2024-06-01") });
		const theirs = await conversion(bo);
		const mine = await list(ada);
		expect(mine.status).toBe(200);
		expect(mine.body.msg).toBe("Airtime conversion successfully retrieved");
		expect(mine.body.data.map((c: any) => String(c._id))).toEqual([
			String(recent._id),
			String(old._id),
		]);
		expect(mine.body.data[0].user).toMatchObject({
			firstName: "Conv",
			email: ada.email,
		});
		// ISS-0050 (fixed): only what the screens show about the person, never the password hash or the BVN
		expect(Object.keys(mine.body.data[0].user).sort()).toEqual(
			["_id", "email", "firstName", "lastName", "telephone"].sort()
		);
		expect(mine.body.data[0].user.password).toBeUndefined();
		expect(mine.body.data[0].user.bvn).toBeUndefined();
		expect(mine.body.paginate).toMatchObject({
			total: 2,
			result: 2,
			page: 1,
			limit: 10,
		});
		const all = await list(boss);
		expect(all.body.data.map((c: any) => String(c._id)).sort()).toEqual(
			[recent, old, theirs].map(c => String(c._id)).sort()
		);
		// ... and an agent gets everyone's, with the same few fields about each person (ISS-0050)
		expect(
			all.body.data.every(
				(c: any) => c.user.password === undefined && c.user.bvn === undefined
			)
		).toBe(true);
		expect(JSON.stringify(all.body)).not.toContain(ada.bvn);
	});

	it("pages and sorts as asked", async () => {
		const ada = await person();
		for (let i = 0; i < 5; i++)
			await conversion(ada, {
				amount: 100 + i,
				createdAt: new Date(Date.UTC(2024, 0, 10 + i)),
			});
		let r = await list(ada, { query: { limit: "2", page: "2" } });
		expect(r.body.data.map((c: any) => c.amount)).toEqual([102, 101]);
		expect(r.body.paginate).toMatchObject({
			total: 5,
			page: 2,
			limit: 2,
			next: true,
			prev: true,
		});
		r = await list(ada, { query: { sort: "amount" } });
		expect(r.body.data[0].amount).toBe(100);
	});

	it("a `user` that is not an id, or is nobody, is answered 404; otherwise it narrows the list", async () => {
		const boss = await agent();
		const ada = await person();
		const bo = await person();
		await conversion(ada);
		const boC = await conversion(bo);
		let r = await list(boss, { params: { user: "nope" } });
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("User not found");
		r = await list(boss, { params: { user: oid() } });
		expect(r.status).toBe(404);
		r = await list(boss, { params: { user: String(bo._id) } });
		expect(r.body.data.map((c: any) => String(c._id))).toEqual([
			String(boC._id),
		]);
	});
});

describe("asking to convert airtime (addConversion)", () => {
	const add = (who: any, body: object = {}, extra: object = {}) =>
		call(controller.addConversion, {
			...as(who),
			method: "POST",
			body: {
				reference: "txn-1",
				network: "mtn",
				amount: "1000",
				credit_mode: "wallet",
				...body,
			},
			...extra,
		});

	it("is closed when the agent has switched it off, or set nothing up, or on the test channel", async () => {
		const ada = await person();
		let r = await add(ada);
		expect(r.status).toBe(400);
		expect(r.body.error[0].param).toBe("airtimeToCash");
		await UseCase.create({ airtimeToCash: "disable" });
		r = await add(ada);
		expect(r.body.error[0]).toMatchObject({
			msg: "This service is currently not available, please try again later",
			param: "airtimeToCash",
		});
		await UseCase.deleteMany({});
		await UseCase.create({});
		r = await add(ada, {}, { userDomain: "test" });
		expect(r.body.error[0].msg).toBe(
			"This service not available for test channel"
		);
		expect(await Conversion.countDocuments()).toBe(0);
	});

	it("checks the credit mode, the amount and its limits", async () => {
		const ada = await person();
		await UseCase.create({ airtimeToCashMini: 500, airtimeToCashMax: 2000 });
		await channel();
		let r = await add(ada, { credit_mode: "cash" });
		expect(r.body.error[0]).toMatchObject({
			msg: "Invalid credit mode",
			param: "credit_mode",
		});
		r = await add(ada, { amount: "0" });
		expect(r.body.error[0]).toMatchObject({
			msg: "Invalid amount, kindly double check",
			param: "amount",
		});
		r = await add(ada, { amount: "100" });
		expect(r.body.error).toEqual([
			{
				msg: "Minimum amount that can be initiated is NGN 500.00",
				param: "airtimeToCashMini",
			},
		]);
		r = await add(ada, { amount: "5000" });
		expect(r.body.error).toEqual([
			{
				msg: "Maximum amount that can be initiated is NGN 2,000.00",
				param: "airtimeToCashMax",
			},
		]);
		expect(await Conversion.countDocuments()).toBe(0);
	});

	it("paying out to a bank needs the bank details", async () => {
		const ada = await person();
		await UseCase.create({});
		await channel();
		const r = await add(ada, { credit_mode: "bank" });
		expect(r.status).toBe(400);
		expect(r.body.error.map((e: any) => e.param)).toEqual([
			"bank_name",
			"account_number",
			"account_name",
		]);
	});

	it("needs a number for that network to be sent to", async () => {
		const ada = await person();
		await UseCase.create({});
		await channel({ network: "GLO" });
		const r = await add(ada);
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			msg: "Conversion channel not available at the moment, please try again later",
			param: "number_sent_to",
		});
		expect(await Conversion.countDocuments()).toBe(0);
	});

	it("records the request with the agent's number and the payout worked out from the percentage, and tells the agents", async () => {
		const ada = await person({ firstName: "Ada", lastName: "Obi" });
		const boss = await agent();
		await UseCase.create({});
		await channel({ percentage: "75" });
		const r = await add(ada, {
			credit_mode: "bank",
			bank_name: "GT Bank",
			account_number: "0123456789",
			account_name: "Ada Obi",
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Conversion submitted for processing");
		const saved = await Conversion.findOne({}).lean();
		expect(saved).toMatchObject({
			reference: "txn-1",
			network: "mtn",
			amount: 1000,
			returnAmount: 750,
			number_sent_to: "08011112222",
			credit_mode: "bank",
			bank_name: "GT Bank",
			account_number: "0123456789",
			account_name: "Ada Obi",
			status: false,
			statusText: "pending",
		});
		expect(String(saved.user)).toBe(String(ada._id));
		expect(saved.item_id).toMatch(/^ARENA\|TEST\|AC\|01\|\d{8}/);
		expect(r.body.data.item_id).toBe(saved.item_id);
		const told = await Notification.findOne({}).lean();
		expect(told.message).toBe(
			"Obi Ada of privilege:user submitted a request for airtime to cash conversion; amount: NGN 1,000 mtn, credit mode: bank"
		);
		expect(told.recipients.map(String)).toEqual([String(boss._id)]);
	});

	it("numbers the person's requests of the last 24 hours one after the other, and starts again for someone else", async () => {
		const ada = await person();
		const bo = await person();
		await UseCase.create({});
		await channel();
		const a1 = (await add(ada)).body.data.item_id;
		const a2 = (await add(ada)).body.data.item_id;
		const b1 = (await add(bo)).body.data.item_id;
		expect([a1, a2, b1].map((id: string) => id.split("|")[3])).toEqual([
			"01",
			"02",
			"01",
		]);
		// one older than 24 hours is not counted
		// createdAt cannot be changed through the model: age them in the collection
		await Conversion.collection.updateMany(
			{ user: ada._id },
			{ $set: { createdAt: new Date("2020-01-01") } }
		);
		const a3 = (await add(ada)).body.data.item_id;
		expect(a3.split("|")[3]).toBe("01");
	});
});

describe("the numbers customers send airtime to (addNumber, updateNumber, getConverterNumber)", () => {
	it("an agent adds one per network, kept in capitals", async () => {
		const boss = await agent();
		const r = await call(controller.addNumber, {
			...as(boss),
			method: "POST",
			body: { network: "mtn", telephone: "08011112222", percentage: "80" },
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Mobile Number added successfully");
		expect(r.body.data).toMatchObject({
			network: "MTN",
			telephone: "08011112222",
			percentage: "80",
		});
		const saved = await Number_.findOne({}).lean();
		expect(saved.network).toBe("MTN");
		expect(String(saved.user)).toBe(String(boss._id));
		const again = await call(controller.addNumber, {
			...as(boss),
			body: { network: "Mtn", telephone: "08033334444", percentage: "70" },
		});
		expect(again.status).toBe(400);
		expect(again.body.error[0]).toMatchObject({ param: "network" });
		expect(await Number_.countDocuments()).toBe(1);
	});

	it("addNumber and updateNumber are closed on the test channel", async () => {
		const boss = await agent();
		for (const handler of [
			controller.addNumber,
			controller.updateNumber,
			controller.getConverterNumber,
		]) {
			const r = await call(handler, { ...as(boss), userDomain: "test" });
			expect(r.status).toBe(400);
			expect(r.body.error[0].msg).toBe(
				"This service not available for test channel"
			);
		}
	});

	it("an agent changes the number or the percentage, keeping what is not sent", async () => {
		const boss = await agent();
		const decoy = await channel({
			network: "GLO",
			telephone: "08099990000",
			percentage: "50",
		});
		const mtn = await channel();
		const update = (id: unknown, body: object) =>
			call(controller.updateNumber, {
				...as(boss),
				method: "PUT",
				params: { id: String(id) },
				body,
			});
		let r = await update("nope", { telephone: "1" });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Invalid update id");
		r = await update(oid(), { telephone: "1" });
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("Updated data not found");
		r = await update(mtn._id, { percentage: "85" });
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Mobile Number updated successfully");
		expect(r.body.data).toMatchObject({
			telephone: "08011112222",
			percentage: "85",
		});
		r = await update(mtn._id, { telephone: "08055556666" });
		expect(r.body.data).toMatchObject({
			telephone: "08055556666",
			percentage: "85",
		});
		expect(await Number_.findById(decoy._id).lean()).toMatchObject({
			telephone: "08099990000",
			percentage: "50",
		});
	});

	it("anyone signed in sees the numbers, without who added them", async () => {
		const ada = await person();
		const boss = await agent();
		await channel({ user: boss._id });
		await channel({ network: "GLO", telephone: "08099990000", user: boss._id });
		const r = await call(controller.getConverterNumber, as(ada));
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Airtime conversion number successfully retrieved");
		expect(r.body.data).toHaveLength(2);
		expect(r.body.data[0].user).toBeUndefined();
		expect(r.body.data.map((d: any) => d.network).sort()).toEqual([
			"GLO",
			"MTN",
		]);
	});
});

describe("declining a conversion (declinedUpdate)", () => {
	const decline = (
		id: unknown,
		body: object = { reason: "no airtime received" },
		extra: object = {}
	) =>
		call(controller.declinedUpdate, {
			...as(boss),
			method: "POST",
			params: { id: String(id) },
			body,
			...extra,
		});
	let boss: any;
	beforeEach(async () => {
		boss = await agent();
	});

	it("is not available on the test channel, and needs a real conversion", async () => {
		const ada = await person();
		const c = await conversion(ada);
		let r = await decline(c._id, undefined, { userDomain: "test" });
		expect(r.status).toBe(400);
		r = await decline("nope");
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Invalid update id");
		r = await decline(oid());
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("Updated data not found");
		expect((await Conversion.findById(c._id)).statusText).toBe("pending");
	});

	it("declines a pending one with the reason, answering with who asked", async () => {
		const ada = await person({ firstName: "Ada" });
		await conversion(ada); // another conversion, made first
		const c = await conversion(ada);
		const r = await decline(c._id);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Conversion marked declined");
		expect(r.body.data).toMatchObject({
			statusText: "declined",
			status: false,
			reason: "no airtime received",
		});
		expect(r.body.data.user.firstName).toBe("Ada");
		// ISS-0050: and only what the screens show about them
		expect(Object.keys(r.body.data.user).sort()).toEqual(
			["_id", "email", "firstName", "lastName", "telephone"].sort()
		);
		const all = await Conversion.find({}).sort("createdAt").lean();
		expect(all.map((x: any) => x.statusText)).toEqual(["pending", "declined"]);
	});

	it("will not decline one that is completed or already declined", async () => {
		const ada = await person();
		const done = await conversion(ada, {
			status: true,
			statusText: "delivered",
		});
		let r = await decline(done._id);
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Conversion already completed");
		const declined = await conversion(ada, { statusText: "declined" });
		r = await decline(declined._id);
		expect(r.body.error[0].msg).toBe("Conversion already declined");
	});

	it("does not overwrite an answer given while it was being declined (ISS-0030)", async () => {
		const ada = await person();
		const done = await conversion(ada, {
			status: true,
			statusText: "delivered",
		});
		const { airtimeConverterRepository: repo } =
			await import("@/server/repositories/airtime-converter.repository");
		// what the handler read a moment before it was completed
		const stale = vi
			.spyOn(repo, "findById")
			.mockResolvedValueOnce({ status: false, statusText: "pending" } as any);
		const r = await decline(done._id);
		stale.mockRestore();
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Conversion already completed");
		expect((await Conversion.findById(done._id)).statusText).toBe("delivered");
	});
});
