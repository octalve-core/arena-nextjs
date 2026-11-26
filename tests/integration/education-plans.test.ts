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

// ADR 0015, stage 1: the education price list (and the provider's lists shown beside it) is read and changed
// through repositories. These tests drive the real controllers against a real MongoDB (only the provider's
// answer is stood in for), and were written (and passed) BEFORE the move.
const DB = `arena_it_education_plans_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");

const axiosGet = vi.fn();
vi.mock("axios", () => ({
	default: { get: (...args: unknown[]) => axiosGet(...args) },
}));

let controller: typeof import("@/server/modules/education/education.controller");
let direct: typeof import("@/server/modules/direct/direct.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let Plan: any, Content: any;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/education/education.controller");
	direct = await import("@/server/modules/direct/direct.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	Plan = await dataModel("education-plan");
	Content = await dataModel("content");
	for (const m of [Plan, Content]) await m.init();
	// The agent who acts is a person the database knows: a picture is recorded as theirs, and PostgreSQL checks that.
	const User = await dataModel("user");
	await User.init();
	await User.deleteMany({});
	await User.create({
		_id: boss.user._id,
		firstName: "Boss",
		lastName: "Agent",
		email: "boss-edu@example.test",
		telephone: "08061990001",
		bvn: "77770000001",
		password: "x",
		privilege: "agent",
		referralCode: "BOSSEDU",
	});
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const m of [Plan, Content]) await m.deleteMany({});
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
const boss = {
	user: {
		_id: new mongoose.Types.ObjectId(),
		privilege: "agent",
		isAdmin: true,
	},
};
const person = (privilege: string, extra: object = {}) => ({
	user: { _id: new mongoose.Types.ObjectId(), privilege, ...extra },
});
const file = (extra: object = {}) => ({
	id: "cloud-1",
	url: "https://files.example.test/waec.png",
	format: "png",
	type: "image",
	name: "waec",
	...extra,
});
const plan = (extra: object = {}) =>
	Plan.create({
		type: "WAEC",
		price: "3000",
		resellerPrice: "2800",
		topuserPrice: "2700",
		...extra,
	});
const oid = () => String(new mongoose.Types.ObjectId());

describe("creating a plan (createEducationPlan)", () => {
	const create = (body: object, who = boss) =>
		call(controller.createEducationPlan, {
			...who,
			method: "POST",
			body,
		});

	it("refuses a price that is zero or less", async () => {
		let r = await create({ type: "waec", price: "0", image: file() });
		expect(r.status).toBe(400);
		expect(r.body.error[0].param).toBe("price");
		r = await create({
			type: "waec",
			price: "5",
			resellerPrice: "-1",
			topuserPrice: "0",
			image: file(),
		});
		expect(r.status).toBe(400);
		expect(r.body.error.map((e: any) => e.param)).toEqual([
			"resellerPrice",
			"price",
		]);
		expect(await Plan.countDocuments()).toBe(0);
	});

	it("a plan of another type does not stand in the way, and is not the one answered", async () => {
		await plan({ type: "NECO", price: "111" });
		const r = await create({ type: "waec", price: "3000", image: file() });
		expect(r.status).toBe(200);
		expect(r.body.data).toMatchObject({ type: "WAEC", price: "3000" });
		expect(await Plan.countDocuments()).toBe(2);
	});

	it("saves the plan with its type in capitals, keeps the picture as a file record owned by the agent, and answers with the picture", async () => {
		const r = await create({
			type: "waec",
			price: "3000",
			resellerPrice: "2800",
			image: file(),
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Education plan successfully created");
		expect(r.body.data).toMatchObject({
			type: "WAEC",
			price: "3000",
			resellerPrice: "2800",
			topuserPrice: "",
			enabler: "enable",
			domain: "live",
		});
		expect(r.body.data.image).toMatchObject({
			url: "https://files.example.test/waec.png",
			type: "image",
			format: "png",
			name: "waec",
		});
		const saved = await Plan.findOne({}).lean();
		const content = await Content.findOne({}).lean();
		expect(String(saved.image)).toBe(String(content._id));
		expect(String(content.reference)).toBe(String(saved._id));
		expect(String(content.user)).toBe(String(boss.user._id));
	});

	it("refuses a type that exists, whatever its capitals", async () => {
		await plan({ type: "WAEC" });
		const r = await create({ type: "waec", price: "5", image: file() });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Education Plan with same type exist");
		expect(await Plan.countDocuments()).toBe(1);
	});

	it("a picture that lacks its format or type is refused with the reasons, and nothing is created (ISS-0049)", async () => {
		for (const bad of [
			file({ format: undefined }),
			file({ type: undefined }),
			file({ url: undefined }),
			file({ id: undefined }),
		]) {
			const r = await create({ type: "neco", price: "5", image: bad });
			expect(r.status).toBe(400);
			expect(r.body.error.length).toBeGreaterThanOrEqual(1);
			expect(r.body.error[0].msg).toMatch(/File response (format|type|url|id)/);
		}
		expect(await Content.countDocuments()).toBe(0);
		expect(await Plan.countDocuments()).toBe(0);
	});
});

describe("changing a plan (updateEducationPlan)", () => {
	const update = (id: unknown, body: object, extra: object = {}) =>
		call(controller.updateEducationPlan, {
			...boss,
			method: "PUT",
			params: { id: String(id) },
			body,
			...extra,
		});
	const withImage = async () => {
		await plan({ type: "NECO", price: "111" }); // another plan, made first
		const content = await Content.create(file());
		const p = await plan({ image: content._id });
		return { p, content };
	};

	it("refuses prices that are zero or less, and an enabler it does not know", async () => {
		const { p, content } = await withImage();
		let r = await update(p._id, { price: "0", image: { _id: content._id } });
		expect(r.body.error[0].param).toBe("price");
		r = await update(p._id, {
			price: "5",
			resellerPrice: "-1",
			image: { _id: content._id },
		});
		expect(r.body.error[0].param).toBe("resellerPrice");
		r = await update(p._id, {
			price: "5",
			enabler: "maybe",
			image: { _id: content._id },
		});
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			param: "enabler",
			suggestions: ["disable", "enable"],
		});
		expect((await Plan.findById(p._id)).price).toBe("3000");
	});

	it("answers 400 for an id that is not one, that is nobody's, or that belongs to the other domain", async () => {
		const { p, content } = await withImage();
		const image = { _id: content._id };
		for (const [id, extra] of [
			["nope", {}],
			[oid(), {}],
			[p._id, { userDomain: "test" }],
		] as const) {
			const r = await update(id, { price: "5", image }, extra);
			expect(r.status).toBe(400);
			expect(r.body.error[0].msg).toBe("Education Plan not found");
		}
	});

	it("changes the prices and the switch, keeping the prices and picture that were not given", async () => {
		const { p, content } = await withImage();
		const r = await update(p._id, {
			price: "3500",
			enabler: "disable",
			image: { _id: content._id },
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Education Plan successfully updated");
		expect(r.body.data).toMatchObject({
			price: "3500",
			resellerPrice: "2800",
			topuserPrice: "2700",
			enabler: "disable",
		});
		expect(r.body.data.image).toMatchObject({ url: file().url });
		const saved = await Plan.findById(p._id).lean();
		expect(String(saved.image)).toBe(String(content._id));
	});

	it("a new picture that is incomplete is refused and changes nothing (ISS-0049)", async () => {
		const { p, content } = await withImage();
		const r = await update(p._id, {
			price: "9999",
			image: file({
				format: undefined,
				url: "https://files.example.test/half.png",
			}),
		});
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toMatch(/File response format/);
		const saved = await Plan.findById(p._id).lean();
		expect(saved.price).toBe("3000");
		expect(String(saved.image)).toBe(String(content._id));
		expect(await Content.countDocuments()).toBe(1);
	});

	it("a new picture replaces the old one and is recorded as the agent's, belonging to the plan", async () => {
		const { p } = await withImage();
		const r = await update(p._id, {
			price: "3500",
			image: file({ id: "cloud-2", url: "https://files.example.test/new.png" }),
		});
		expect(r.status).toBe(200);
		expect(r.body.data.image.url).toBe("https://files.example.test/new.png");
		const fresh = await Content.findOne({
			url: "https://files.example.test/new.png",
		}).lean();
		expect(String(fresh.reference)).toBe(String(p._id));
		expect(String(fresh.user)).toBe(String(boss.user._id));
		expect(String((await Plan.findById(p._id).lean()).image)).toBe(
			String(fresh._id)
		);
	});

	it("a change that sends no picture keeps the plan's picture", async () => {
		const { p, content } = await withImage();
		const r = await update(p._id, { price: "3500" });
		expect(r.status).toBe(200);
		const saved = await Plan.findById(p._id).lean();
		expect(saved.price).toBe("3500");
		expect(String(saved.image)).toBe(String(content._id));
	});
});

describe("deleting a plan (deleteEducationPlan)", () => {
	const del = (id: unknown, extra: object = {}) =>
		call(controller.deleteEducationPlan, {
			...boss,
			method: "DELETE",
			params: { id: String(id) },
			...extra,
		});

	it("answers 400 for an id that is not one, that is nobody's, or that is of the other domain", async () => {
		const p = await plan();
		for (const [id, extra] of [
			["nope", {}],
			[oid(), {}],
			[p._id, { userDomain: "test" }],
		] as const) {
			const r = await del(id, extra);
			expect(r.status).toBe(400);
			expect(r.body.error[0].msg).toBe("Education Plan not found");
		}
		expect(await Plan.countDocuments()).toBe(1);
	});

	it("removes the plan and only that plan", async () => {
		const a = await plan({ type: "WAEC" });
		const b = await plan({ type: "NECO" });
		const r = await del(a._id);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Education Plan successfully deleted");
		expect(await Plan.findById(a._id)).toBeNull();
		expect(await Plan.findById(b._id)).not.toBeNull();
	});
});

describe("the education plans a person sees (getEducationPlans, getEducationTypes)", () => {
	const both = [
		["getEducationPlans", () => controller.getEducationPlans],
		["getEducationTypes", () => direct.getEducationTypes],
	] as const;

	for (const [name, handler] of both) {
		describe(name, () => {
			it("lists every plan, newest first, priced for the person's level", async () => {
				await plan({ type: "WAEC", createdAt: new Date("2024-01-01") });
				await plan({
					type: "NECO",
					resellerPrice: "",
					topuserPrice: "",
					price: "2500",
					createdAt: new Date("2024-06-01"),
				});
				await plan({
					type: "TEST",
					domain: "test",
					createdAt: new Date("2023-01-01"),
				});
				const price = async (who: Record<string, unknown>) =>
					(await call(handler(), who)).body.data.map((d: any) => [
						d.type,
						d.price,
					]);
				expect(await price(person("user"))).toEqual([
					["NECO", "2500"],
					["WAEC", "3000"],
					["TEST", "3000"],
				]);
				expect(await price(person("reseller"))).toEqual([
					["NECO", "2500"], // no reseller price: the ordinary one
					["WAEC", "2800"],
					["TEST", "2800"],
				]);
				expect(await price(person("topuser"))).toEqual([
					["NECO", "2500"],
					["WAEC", "2700"],
					["TEST", "2700"],
				]);
				// an admin always sees the ordinary price
				expect(await price(person("reseller", { isAdmin: true }))).toEqual([
					["NECO", "2500"],
					["WAEC", "3000"],
					["TEST", "3000"],
				]);
			});

			it("the web page's copy carries the whole record; the API channel's is trimmed and priced for resellers", async () => {
				const content = await Content.create(file());
				await plan({ image: content._id });
				const web = await call(handler(), person("user"));
				expect(web.status).toBe(200);
				expect(web.body.data[0]).toMatchObject({
					type: "WAEC",
					enabler: "enable",
					domain: "live",
					resellerPrice: "2800",
				});
				const api = await call(handler(), {
					...person("user"),
					userAuth: "api",
				});
				expect(api.body.data).toHaveLength(1);
				expect(Object.keys(api.body.data[0]).sort()).toEqual([
					"image",
					"price",
					"type",
				]);
				expect(api.body.data[0]).toMatchObject({
					type: "WAEC",
					price: "2800",
					image: { url: file().url },
				});
			});
		});
	}

	it("getEducationPlans answers an empty list when there are no plans and never asks the provider", async () => {
		const r = await call(controller.getEducationPlans, person("user"));
		expect(r.body.msg).toBe("Education plans successfully retrieved");
		expect(r.body.data).toEqual([]);
		expect(axiosGet).not.toHaveBeenCalled();
	});

	it("getEducationTypes falls back to the provider's list when the agent has no plans", async () => {
		axiosGet.mockResolvedValue({
			data: { data: [{ type: "WAEC", price: 100 }] },
		});
		const r = await call(direct.getEducationTypes, person("user"));
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Education package successfully retrieved");
		expect(r.body.data).toEqual([{ type: "WAEC", price: 100 }]);
		expect(axiosGet.mock.calls[0][0]).toBe("/api/v1/direct/education");
	});

	it("getEducationTypes reports a provider that is down", async () => {
		axiosGet.mockRejectedValueOnce(new Error("getaddrinfo ENOTFOUND"));
		const r = await call(direct.getEducationTypes, person("user"));
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe(
			"Service currently unavailable, try again later"
		);
	});
});
