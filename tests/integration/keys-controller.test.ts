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

// ADR 0015, stage 1: the reseller API keys are read and changed through a repository. These tests drive the
// real controllers against a real MongoDB, and were written (and passed) BEFORE the move.
const DB = `arena_it_keys_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");

// the key generator answers from a queue when a test fills it (to force a clash), and as usual otherwise
const queued: string[] = [];
vi.mock("@/server/lib/api-helpers", async importOriginal => {
	const original =
		await importOriginal<typeof import("@/server/lib/api-helpers")>();
	return {
		...original,
		getUniquePasscode: (
			...args: Parameters<typeof original.getUniquePasscode>
		) => (queued.length ? queued.shift() : original.getUniquePasscode(...args)),
	};
});

let controller: typeof import("@/server/modules/keys/keys.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any, Apikey: any;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller = await import("@/server/modules/keys/keys.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	User = (await import("@/server/models/user.model")).default;
	Apikey = (await import("@/server/models/apikey.model")).default;
	for (const m of [User, Apikey]) await m.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	queued.length = 0;
	for (const m of [User, Apikey]) await m.deleteMany({});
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
const person = () => {
	n += 1;
	return User.create({
		firstName: "Key",
		lastName: `Person${n}`,
		email: `key${n}@example.test`,
		telephone: `0807500${String(n).padStart(4, "0")}`,
		bvn: `5555${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		privilege: "user",
		referralCode: `KY${n}`,
	});
};
const as = (u: any, extra: object = {}) => ({ user: u.toObject(), ...extra });
const keyOf = (u: any, extra: object = {}) =>
	Apikey.create({
		user: u._id,
		test_key: `sk_test_${Math.random()}`,
		live_key: `sk_live_${Math.random()}`,
		...extra,
	});
const row = (u: any) => Apikey.findOne({ user: u._id }).lean();

const handlers = () =>
	[
		controller.fetchApikey,
		controller.generateApikey,
		controller.upgradeUserApikey,
		controller.addWebookApikey,
		controller.removeWebookApikey,
	] as const;

describe("every key page", () => {
	it("is closed to the API channel and to the test channel, and changes nothing", async () => {
		const ada = await person();
		await keyOf(ada);
		const before = await row(ada);
		for (const handler of handlers()) {
			let r = await call(handler, { ...as(ada), userAuth: "api" });
			expect(r.status).toBe(400);
			expect(r.body.error[0].msg).toBe(
				"This service not available for api channel"
			);
			r = await call(handler, { ...as(ada), userDomain: "test" });
			expect(r.status).toBe(400);
			expect(r.body.error[0].msg).toBe(
				"This service not available for test channel"
			);
		}
		expect(await row(ada)).toEqual(before);
	});
});

describe("reading the keys (fetchApikey)", () => {
	it("no key yet is a normal answer", async () => {
		const ada = await person();
		const r = await call(controller.fetchApikey, as(ada));
		expect(r.status).toBe(200);
		expect(r.body).toEqual({
			msg: "You have not generated any api key yet",
			data: null,
		});
	});

	it("gives the person's own keys and address, and not the owner or anyone else's", async () => {
		const ada = await person();
		const bo = await person();
		await keyOf(ada, {
			test_key: "sk_test_ada",
			live_key: "sk_live_ada",
			webhook: "https://ada.example.test/hook",
		});
		await keyOf(bo, { test_key: "sk_test_bo", live_key: "sk_live_bo" });
		const r = await call(controller.fetchApikey, as(ada));
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Api key retrieved successfully");
		expect(r.body.data).toMatchObject({
			test_key: "sk_test_ada",
			live_key: "sk_live_ada",
			webhook: "https://ada.example.test/hook",
		});
		expect(Object.keys(r.body.data).sort()).toEqual(
			["_id", "live_key", "test_key", "webhook"].sort()
		);
	});
});

describe("making keys (generateApikey)", () => {
	it("makes a test key and a live key for a person with none", async () => {
		const ada = await person();
		const r = await call(controller.generateApikey, {
			...as(ada),
			method: "POST",
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Api key generated successfully");
		expect(r.body.data.test_key).toMatch(/^sk_test_[A-Za-z0-9]{24}$/);
		expect(r.body.data.live_key).toMatch(/^sk_live_[A-Za-z0-9]{24}$/);
		expect(Object.keys(r.body.data).sort()).toEqual([
			"_id",
			"live_key",
			"test_key",
		]);
		const saved = await row(ada);
		expect(saved).toMatchObject({
			test_key: r.body.data.test_key,
			live_key: r.body.data.live_key,
		});
		expect(await Apikey.countDocuments()).toBe(1);
	});

	it("making them again replaces both keys on the same record and keeps the address", async () => {
		const ada = await person();
		const first = await keyOf(ada, {
			test_key: "sk_test_old",
			live_key: "sk_live_old",
			webhook: "https://ada.example.test/hook",
		});
		const r = await call(controller.generateApikey, {
			...as(ada),
			method: "POST",
		});
		expect(r.status).toBe(200);
		expect(r.body.data.test_key).not.toBe("sk_test_old");
		expect(r.body.data.live_key).not.toBe("sk_live_old");
		expect(r.body.data.webhook).toBe("https://ada.example.test/hook");
		expect(await Apikey.countDocuments()).toBe(1);
		expect(String((await row(ada))._id)).toBe(String(first._id));
	});

	it("never hands out a key somebody already has", async () => {
		const ada = await person();
		const bo = await person();
		await keyOf(bo, {
			test_key: "sk_test_taken",
			live_key: "sk_live_takenlive",
		});
		// each generator is asked again after a clash: the test key's first answer and the live key's first answer clash
		queued.push("taken", "freshtest", "takenlive", "freshlive");
		const r = await call(controller.generateApikey, {
			...as(ada),
			method: "POST",
		});
		expect(r.status).toBe(200);
		expect(r.body.data).toMatchObject({
			test_key: "sk_test_freshtest",
			live_key: "sk_live_freshlive",
		});
		expect(queued).toHaveLength(0);
	});
});

describe("the reseller upgrade (upgradeUserApikey)", () => {
	it("needs keys first", async () => {
		const ada = await person();
		const r = await call(controller.upgradeUserApikey, as(ada));
		expect(r.status).toBe(404);
		expect(r.body.error[0].msg).toBe("User have not generated any api key yet");
	});

	it("LEGACY (ISS-0048): answers that the key was upgraded but stores nothing, because the record has no `privilege` field", async () => {
		const ada = await person();
		await keyOf(ada);
		const before = await row(ada);
		const r = await call(controller.upgradeUserApikey, {
			...as(ada),
			method: "PUT",
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Api key upgraded successfully");
		const after = await row(ada);
		expect(after.privilege).toBeUndefined();
		expect(after.test_key).toBe(before.test_key);
	});
});

describe("the webhook address (addWebookApikey, removeWebookApikey)", () => {
	it("both need keys first", async () => {
		const ada = await person();
		for (const handler of [
			controller.addWebookApikey,
			controller.removeWebookApikey,
		]) {
			const r = await call(handler, {
				...as(ada),
				body: { webhook: "https://x.test" },
			});
			expect(r.status).toBe(404);
			expect(r.body.error[0].msg).toBe(
				"User have not generated any api key yet"
			);
		}
	});

	it("sets the address and answers with the keys and the address", async () => {
		const ada = await person();
		await keyOf(ada, { test_key: "sk_test_a", live_key: "sk_live_a" });
		const r = await call(controller.addWebookApikey, {
			...as(ada),
			method: "POST",
			body: { webhook: "https://ada.example.test/in" },
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Webhook endpoint successfully added");
		expect(r.body.data).toMatchObject({
			test_key: "sk_test_a",
			live_key: "sk_live_a",
			webhook: "https://ada.example.test/in",
		});
		expect((await row(ada)).webhook).toBe("https://ada.example.test/in");
	});

	it("removes the address, leaving the keys", async () => {
		const ada = await person();
		await keyOf(ada, {
			test_key: "sk_test_a",
			live_key: "sk_live_a",
			webhook: "https://ada.example.test/in",
		});
		const r = await call(controller.removeWebookApikey, {
			...as(ada),
			method: "PUT",
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Webhook endpoint removed successfully");
		expect(r.body.data).toMatchObject({
			test_key: "sk_test_a",
			live_key: "sk_live_a",
			webhook: "",
		});
		expect(await row(ada)).toMatchObject({
			webhook: "",
			test_key: "sk_test_a",
		});
	});

	it("changes only the caller's own record", async () => {
		const ada = await person();
		const bo = await person();
		await keyOf(ada);
		await keyOf(bo, { webhook: "https://bo.example.test" });
		await call(controller.addWebookApikey, {
			...as(ada),
			body: { webhook: "https://ada.example.test" },
		});
		await call(controller.removeWebookApikey, { ...as(ada) });
		expect((await row(bo)).webhook).toBe("https://bo.example.test");
	});
});
