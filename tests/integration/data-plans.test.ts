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
import { dataModel } from "../support/data";

// ADR 0015, stage 1: the agent's data price list is read and changed through a repository. These tests drive the
// real controllers against a real MongoDB (only the provider's price list is stood in for), and were written
// (and passed) BEFORE the move.
const DB = `arena_it_data_plans_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");

const axiosGet = vi.fn();
vi.mock("axios", () => ({
	default: { get: (...args: unknown[]) => axiosGet(...args) },
}));

let controller: typeof import("@/server/modules/data/data.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let DataPlan: any;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/data/data.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	DataPlan = await dataModel("data-plan");
	await DataPlan.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	await DataPlan.deleteMany({});
	axiosGet.mockReset();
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
			user: { _id: new mongoose.Types.ObjectId(), privilege: "user" },
			...req,
		},
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};
const agent = {
	user: { _id: new mongoose.Types.ObjectId(), privilege: "agent" },
};
const customer = (privilege = "user") => ({
	user: { _id: new mongoose.Types.ObjectId(), privilege },
});

// the provider's own price list
const provider = [
	{ network: "MTN", planId: 1, name: "1GB", price: 250, validity: "30 days" },
	{ network: "MTN", planId: 2, name: "2GB", price: 500, validity: "30 days" },
	{ network: "GLO", planId: 1, name: "1GB", price: 240, validity: "30 days" },
];
const providerAnswers = (data = provider) =>
	axiosGet.mockResolvedValue({ data: { data } });
const plan = (extra: object = {}) =>
	DataPlan.create({
		network: "MTN",
		planId: "1",
		price: "300",
		reseller_price: "280",
		topuser_price: "270",
		...extra,
	});
const oid = () => String(new mongoose.Types.ObjectId());

describe("the data plans a person can buy (getNormalDataPlans)", () => {
	it("asks the provider for its list", async () => {
		providerAnswers();
		await call(controller.getNormalDataPlans, agent);
		expect(axiosGet).toHaveBeenCalledTimes(1);
		const [url, options] = axiosGet.mock.calls[0];
		expect(url).toBe("/api/v1/data");
		expect(options.headers.Authorization).toMatch(/^Bearer /);
	});

	it("explains a provider that cannot be reached, and passes on one that answers with a reason", async () => {
		axiosGet.mockRejectedValueOnce(new Error("getaddrinfo ENOTFOUND host"));
		let r = await call(controller.getNormalDataPlans, agent);
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe(
			"Service currently unavailable, try again later"
		);
		expect(r.body.error[0].param).toBe("provider");
		axiosGet.mockRejectedValueOnce({
			message: "x",
			response: { data: { message: "Insufficient balance" } },
		});
		r = await call(controller.getNormalDataPlans, agent);
		expect(r.body.error[0].msg).toBe("Insufficient balance");
	});

	it("a customer sees only the enabled plans the provider also has, with the provider's details and no provider price", async () => {
		providerAnswers();
		await plan({ network: "MTN", planId: "1" });
		await plan({ network: "MTN", planId: "2", enabler: "disable" });
		await plan({ network: "AIRTEL", planId: "9" }); // the provider does not have it
		const r = await call(controller.getNormalDataPlans, customer());
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Data plan successfully retrieved");
		expect(r.body.data).toHaveLength(1);
		expect(r.body.data[0]).toMatchObject({
			network: "MTN",
			planId: "1",
			name: "1GB",
			validity: "30 days",
			price: "300",
			reseller_price: "280",
			enabler: "enable",
		});
		expect(r.body.data[0].provider_price).toBeUndefined();
	});

	it("an agent sees every plan the provider has (disabled ones too), newest first, with the provider's price", async () => {
		providerAnswers();
		await plan({
			network: "MTN",
			planId: "1",
			createdAt: new Date("2024-01-01"),
		});
		await plan({
			network: "GLO",
			planId: "1",
			enabler: "disable",
			createdAt: new Date("2024-06-01"),
		});
		const r = await call(controller.getNormalDataPlans, agent);
		expect(r.body.data.map((d: any) => d.network)).toEqual(["GLO", "MTN"]);
		expect(r.body.data[0]).toMatchObject({
			enabler: "disable",
			provider_price: 240,
		});
		expect(r.body.data[1].provider_price).toBe(250);
	});

	it("the API channel gets a trimmed copy priced for the caller's level", async () => {
		providerAnswers();
		await plan();
		const asReseller = await call(controller.getNormalDataPlans, {
			...customer("reseller"),
			userAuth: "api",
		});
		const row = asReseller.body.data[0];
		expect(row).toMatchObject({
			network: "MTN",
			planId: "1",
			name: "1GB",
			price: "280",
		});
		for (const gone of [
			"_id",
			"__v",
			"createdAt",
			"updatedAt",
			"domain",
			"enabler",
			"reseller_price",
			"topuser_price",
			"provider_price",
		])
			expect(row[gone], gone).toBeUndefined();
		const asTop = await call(controller.getNormalDataPlans, {
			...customer("topuser"),
			userAuth: "api",
		});
		expect(asTop.body.data[0].price).toBe("270");
		const asAgent = await call(controller.getNormalDataPlans, {
			...agent,
			userAuth: "api",
		});
		expect(asAgent.body.data[0].price).toBe("300");
		expect(asAgent.body.data[0].provider_price).toBeUndefined();
	});

	it("narrows by the plan's name, or picks one plan by its id", async () => {
		providerAnswers();
		await plan({ network: "MTN", planId: "1" });
		await plan({ network: "MTN", planId: "2" });
		let r = await call(controller.getNormalDataPlans, {
			...agent,
			query: { category: "2GB" },
		});
		expect(r.body.data).toHaveLength(1);
		expect(r.body.data[0].planId).toBe("2");
		// a plan id picks ONE plan, answered as an object and not a list (and nothing when there is none)
		r = await call(controller.getNormalDataPlans, {
			...agent,
			query: { planId: "1" },
		});
		expect(Array.isArray(r.body.data)).toBe(false);
		expect(r.body.data).toMatchObject({ network: "MTN", planId: "1" });
		r = await call(controller.getNormalDataPlans, {
			...agent,
			query: { planId: "77" },
		});
		expect(r.body.data).toBeUndefined();
	});
});

describe("creating a plan (createDataPlan)", () => {
	const create = (body: object) =>
		call(controller.createDataPlan, { ...agent, method: "POST", body });

	it("refuses a price that is zero or less", async () => {
		for (const [body, param] of [
			[{ network: "MTN", planId: "1", price: "0" }, "price"],
			[
				{ network: "MTN", planId: "1", price: "5", reseller_price: "-1" },
				"reseller_price",
			],
			[
				{ network: "MTN", planId: "1", price: "5", topuser_price: "0.0" },
				"topuser_price",
			],
		] as const) {
			const r = await create(body);
			expect(r.status).toBe(400);
			expect(r.body.error[0].param).toBe(param);
		}
		expect(axiosGet).not.toHaveBeenCalled();
	});

	it("refuses a plan the provider does not sell, and reports a provider that is down", async () => {
		providerAnswers();
		let r = await create({ network: "MTN", planId: "99", price: "5" });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Data Plan not found");
		axiosGet.mockRejectedValueOnce(new Error("getaddrinfo ENOTFOUND"));
		r = await create({ network: "MTN", planId: "1", price: "5" });
		expect(r.body.error[0].msg).toBe(
			"Service currently unavailable, try again later"
		);
		expect(await DataPlan.countDocuments()).toBe(0);
	});

	it("saves the agent's prices for a plan the provider sells, and answers with both", async () => {
		providerAnswers();
		const r = await create({
			network: "mtn",
			planId: "1",
			price: "300",
			reseller_price: "280",
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Data plan successfully created");
		expect(r.body.data).toMatchObject({
			network: "mtn",
			planId: "1",
			price: "300",
			reseller_price: "280",
			topuser_price: "",
			enabler: "enable",
			domain: "live",
			name: "1GB",
			provider_price: 250,
		});
		const saved = await DataPlan.find({}).lean();
		expect(saved).toHaveLength(1);
		expect(saved[0]).toMatchObject({
			network: "mtn",
			planId: "1",
			price: "300",
		});
	});

	it("refuses a second plan for the same network and plan", async () => {
		providerAnswers();
		await plan({ network: "MTN", planId: "1" });
		const r = await create({ network: "MTN", planId: "1", price: "5" });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toMatch(/same network and plan type exist/);
		expect(await DataPlan.countDocuments()).toBe(1);
	});
});

describe("changing a plan (updateDataPlan)", () => {
	const update = (id: unknown, body: object) =>
		call(controller.updateDataPlan, {
			...agent,
			method: "PUT",
			params: { id: String(id) },
			body,
		});

	it("refuses prices that are zero or less, and an enabler it does not know", async () => {
		const p = await plan();
		let r = await update(p._id, { price: "0" });
		expect(r.body.error[0].param).toBe("price");
		r = await update(p._id, { price: "5", reseller_price: "" });
		expect(r.body.error[0].param).toBe("reseller_price");
		r = await update(p._id, { price: "5", topuser_price: "-2" });
		expect(r.body.error[0].param).toBe("topuser_price");
		r = await update(p._id, { price: "5", enabler: "maybe" });
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			msg: "Request type not valid",
			param: "enabler",
			suggestions: ["disable", "enable"],
		});
		expect((await DataPlan.findById(p._id)).price).toBe("300");
	});

	it("answers 400 for an id that is not one or that is nobody's", async () => {
		await plan(); // another plan exists: it must not be taken for the one asked for
		for (const id of ["nope", oid()]) {
			const r = await update(id, { price: "5" });
			expect(r.status).toBe(400);
			expect(r.body.error[0].msg).toBe("Data Plan not found");
		}
	});

	it("changes the prices and the switch, keeping what was not given, and answers with the provider's details", async () => {
		providerAnswers();
		const decoy = await plan({ network: "GLO", planId: "1", price: "111" });
		const p = await plan();
		const r = await update(p._id, { price: "320", enabler: "disable" });
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Data plan successfully updated");
		expect(r.body.data).toMatchObject({
			price: "320",
			reseller_price: "280",
			topuser_price: "270",
			enabler: "disable",
			name: "1GB",
			provider_price: 250,
		});
		expect(await DataPlan.findById(p._id).lean()).toMatchObject({
			price: "320",
			reseller_price: "280",
			enabler: "disable",
		});
		expect((await DataPlan.findById(decoy._id)).price).toBe("111");
	});

	it("keeps the old price when none is given", async () => {
		providerAnswers();
		const p = await plan();
		const r = await update(p._id, { reseller_price: "260" });
		expect(r.status).toBe(200);
		expect(await DataPlan.findById(p._id).lean()).toMatchObject({
			price: "300",
			reseller_price: "260",
			topuser_price: "270",
			enabler: "enable",
		});
	});

	it("LEGACY: when the provider is down the change is already saved, but the page is told it failed", async () => {
		const p = await plan();
		axiosGet.mockRejectedValueOnce(new Error("getaddrinfo ENOTFOUND"));
		const r = await update(p._id, { price: "999" });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe(
			"Service currently unavailable, try again later"
		);
		expect((await DataPlan.findById(p._id)).price).toBe("999");
	});
});

describe("deleting a plan (deleteDataPlan)", () => {
	const del = (id: unknown) =>
		call(controller.deleteDataPlan, {
			...agent,
			method: "DELETE",
			params: { id: String(id) },
		});

	it("answers 400 for an id that is not one or that is nobody's", async () => {
		await plan();
		for (const id of ["nope", oid()]) {
			const r = await del(id);
			expect(r.status).toBe(400);
			expect(r.body.error[0].msg).toBe("Data Plan not found");
		}
	});

	it("removes the plan and only that plan", async () => {
		const b = await plan({ planId: "2" });
		const a = await plan({ planId: "1" });
		const r = await del(a._id);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Data plan successfully deleted");
		expect(await DataPlan.findById(a._id)).toBeNull();
		expect(await DataPlan.findById(b._id)).not.toBeNull();
	});
});
