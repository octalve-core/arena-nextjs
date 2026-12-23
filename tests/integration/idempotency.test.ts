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

// ADR 0015, stage 1: the idempotency middleware keeps its records through a repository. It guards payments (a
// retried request must not pay twice), so it is tested end to end against a real MongoDB, and was written (and
// passed) BEFORE the move.
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");

let middleware: typeof import("@/server/middleware/idempotency").paymentIdempotency;
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let Key: any;

beforeAll(async () => {
	({ paymentIdempotency: middleware } =
		await import("@/server/middleware/idempotency"));
	({ ApiResponse } = await import("@/server/http/response"));
	Key = await dataModel("idempotency-key");
	await Key.init();
});
afterAll(async () => {});
beforeEach(async () => {
	await Key.deleteMany({});
	const User = await dataModel("user");
	for (const [person, name] of [
		[ada, "ada"],
		[bo, "bo"],
	] as const)
		if (!(await User.findById(person._id)))
			await User.create({
				_id: person._id,
				firstName: name,
				lastName: "Test",
				email: `${name}@example.test`,
				telephone: `0800000${name.length}`,
				bvn: `2222222222${name.length}`,
				password: "hashed",
			});
});

// the people the keys belong to: a key is tied to a person who exists
const ada = { _id: new ObjectId() };
const bo = { _id: new ObjectId() };

/**
 * Sends one request through the middleware the way the dispatcher does. When it lets the request on (next()), the
 * "handler" answers `answer` (so the middleware can record it); otherwise the middleware has answered itself.
 */
const request = async (
	options: {
		key?: string | null;
		user?: { _id: unknown } | null;
		body?: object;
		path?: string;
		answer?: { status: number; body: object };
	} = {}
) => {
	const key = options.key === undefined ? "key-12345678" : options.key;
	const headers: Record<string, string> = key ? { "idempotency-key": key } : {};
	const req: any = {
		method: "POST",
		baseUrl: "/api/v1/airtime",
		path: options.path ?? "/buy",
		body: options.body ?? { amount: 100, phone: "0800" },
		user: options.user === undefined ? ada : options.user,
		header: (name: string) => headers[name.toLowerCase()],
	};
	const res = new ApiResponse();
	let nexted = false;
	await middleware(req, res, () => {
		nexted = true;
		const answer = options.answer ?? { status: 200, body: { msg: "paid" } };
		res.status(answer.status).json(answer.body);
	});
	const out = res.toResponse();
	return {
		nexted,
		status: out.status,
		body: await out.json().catch(() => null),
		replayed: out.headers.get("Idempotency-Replayed") === "true",
	};
};
/** The middleware records the answer after it is sent: wait until the record shows it. */
const recorded = async (status: string) =>
	vi.waitFor(async () => {
		expect((await Key.findOne({}).lean())?.status).toBe(status);
	});

describe("a request with no key, or that cannot be tied to a person", () => {
	it("goes straight on and records nothing", async () => {
		let r = await request({ key: null });
		expect(r.nexted).toBe(true);
		r = await request({ user: null });
		expect(r.nexted).toBe(true);
		expect(await Key.countDocuments()).toBe(0);
	});

	it("`X-Idempotency-Key` works like `Idempotency-Key`", async () => {
		const req: any = {
			method: "POST",
			baseUrl: "/api/v1/x",
			path: "/y",
			body: {},
			user: ada,
			header: (name: string) =>
				name.toLowerCase() === "x-idempotency-key"
					? "alt-key-12345"
					: undefined,
		};
		const res = new ApiResponse();
		let nexted = false;
		await middleware(req, res, () => {
			nexted = true;
			res.json({ ok: true });
		});
		expect(nexted).toBe(true);
		await vi.waitFor(async () => expect(await Key.countDocuments()).toBe(1));
		expect((await Key.findOne({}).lean()).key).toBe("alt-key-12345");
	});

	it("refuses a key that is too short or too long, without recording it", async () => {
		for (const key of ["short", "x".repeat(129), "   ", "  7chars "]) {
			const r = await request({ key });
			expect(r.status, key).toBe(400);
			expect(r.nexted).toBe(false);
			expect(r.body.error[0]).toEqual({
				msg: "Invalid Idempotency-Key. Use 8 to 128 characters",
				param: "idempotency_key",
			});
		}
		expect(await Key.countDocuments()).toBe(0);
	});
});

describe("the first request with a key", () => {
	it("goes on, and the answer it gives is recorded as completed", async () => {
		const r = await request({
			answer: { status: 201, body: { msg: "created" } },
		});
		expect(r.nexted).toBe(true);
		expect(r.status).toBe(201);
		await recorded("completed");
		const saved = await Key.findOne({}).lean();
		expect(saved).toMatchObject({
			key: "key-12345678",
			scope: "POST:/api/v1/airtime/buy",
			status: "completed",
			responseStatus: 201,
			responseBody: { msg: "created" },
		});
		expect(String(saved.user)).toBe(String(ada._id));
		expect(saved.requestHash).toMatch(/^[0-9a-f]{64}$/);
	});

	it("an answer of 500 or more is recorded as failed, a refusal (4xx) as completed", async () => {
		await request({ answer: { status: 502, body: { msg: "provider down" } } });
		await recorded("failed");
		await Key.deleteMany({});
		await request({ answer: { status: 400, body: { msg: "no" } } });
		await recorded("completed");
		expect((await Key.findOne({}).lean()).responseStatus).toBe(400);
	});
});

describe("the same key again", () => {
	it("a finished request is answered from the record, with the replay header, and does not run again", async () => {
		await request({ answer: { status: 201, body: { msg: "created" } } });
		await recorded("completed");
		const again = await request({
			answer: { status: 200, body: { msg: "SECOND RUN" } },
		});
		expect(again.nexted).toBe(false);
		expect(again.replayed).toBe(true);
		expect(again.status).toBe(201);
		expect(again.body).toEqual({ msg: "created" });
		expect(await Key.countDocuments()).toBe(1);
	});

	it("key order in the body does not matter, but the content does", async () => {
		await request({ body: { amount: 100, phone: "0800" } });
		await recorded("completed");
		const same = await request({ body: { phone: "0800", amount: 100 } });
		expect(same.replayed).toBe(true);
		const different = await request({ body: { amount: 999, phone: "0800" } });
		expect(different.status).toBe(409);
		expect(different.nexted).toBe(false);
		expect(different.body.error[0]).toEqual({
			msg: "Idempotency-Key already used with a different request payload",
			param: "idempotency_key",
		});
	});

	it("one still being processed is refused, not run a second time", async () => {
		const first = vi.fn();
		let release!: () => void;
		const held = new Promise<void>(resolve => (release = resolve));
		const req = (): any => ({
			method: "POST",
			baseUrl: "/api/v1/airtime",
			path: "/buy",
			body: { amount: 100 },
			user: ada,
			header: (name: string) =>
				name.toLowerCase() === "idempotency-key" ? "key-12345678" : undefined,
		});
		const res1 = new ApiResponse();
		const running = middleware(req(), res1, () => {
			first();
		});
		await running; // the first has been let on and has not answered yet
		expect(first).toHaveBeenCalledTimes(1);
		expect((await Key.findOne({}).lean()).status).toBe("in_progress");
		const second = await request({ body: { amount: 100 } });
		expect(second.nexted).toBe(false);
		expect(second.status).toBe(409);
		expect(second.body.error[0].msg).toBe(
			"A request with this Idempotency-Key is already being processed"
		);
		release();
		await held;
	});

	it("two at the same moment: exactly one goes on", async () => {
		let ran = 0;
		const send = async () => {
			const req: any = {
				method: "POST",
				baseUrl: "/api/v1/airtime",
				path: "/buy",
				body: { amount: 100 },
				user: ada,
				header: (name: string) =>
					name.toLowerCase() === "idempotency-key" ? "key-12345678" : undefined,
			};
			const res = new ApiResponse();
			await middleware(req, res, () => {
				ran += 1;
				res.json({ msg: "paid" });
			});
			return res.toResponse().status;
		};
		const results = await Promise.all([send(), send(), send()]);
		expect(ran).toBe(1);
		// the others are told it is in progress (409), or, if the first has finished by then, get its answer back (200)
		expect(results.every(status => status === 409 || status === 200)).toBe(
			true
		);
		expect(
			results.filter(status => status === 200).length
		).toBeGreaterThanOrEqual(1);
		expect(await Key.countDocuments()).toBe(1);
	});
});

describe("what a key is tied to", () => {
	it("the person: the same key from someone else is a new request", async () => {
		await request({ user: ada });
		await recorded("completed");
		const other = await request({
			user: bo,
			answer: { status: 200, body: { msg: "bo paid" } },
		});
		expect(other.nexted).toBe(true);
		expect(other.replayed).toBe(false);
		await vi.waitFor(async () => expect(await Key.countDocuments()).toBe(2));
	});

	it("the route: the same key on another route is a new request", async () => {
		await request({ path: "/buy" });
		await recorded("completed");
		const other = await request({ path: "/converter" });
		expect(other.nexted).toBe(true);
		await vi.waitFor(async () => expect(await Key.countDocuments()).toBe(2));
		expect((await Key.find({}).lean()).map((k: any) => k.scope).sort()).toEqual(
			["POST:/api/v1/airtime/buy", "POST:/api/v1/airtime/converter"]
		);
	});
});
