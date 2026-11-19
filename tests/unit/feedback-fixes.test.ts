import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";

// ISS-0005 (the admin list called a method APIfeatures does not have) and ISS-0006 (the mail-failure handler
// used an import that was missing). In-memory fakes: no database, no mail.
const db = vi.hoisted(() => ({
	rows: [] as any[],
	saves: [] as any[],
	mail: vi.fn(),
	sorts: [] as any[],
}));

vi.mock("@/server/models/contact.model", () => {
	class Query {
		sort(by: unknown) {
			db.sorts.push(by);
			return this;
		}
		skip() {
			return this;
		}
		limit() {
			return this;
		}
		then(resolve: (v: unknown) => unknown) {
			return Promise.resolve(db.rows).then(resolve);
		}
	}
	return {
		default: Object.assign(
			class {
				constructor(public d: any) {}
				save() {
					db.saves.push(this.d);
					return Promise.resolve();
				}
			},
			{
				find: () => new Query(),
				countDocuments: () => Promise.resolve(db.rows.length),
			}
		),
	};
});
vi.mock("@/server/lib/mailer", () => ({
	EmailGmail: (...a: unknown[]) => db.mail(...a),
}));

const run = async (
	handler: (req: ApiRequest, res: ApiResponse) => Promise<unknown>,
	req: Partial<ApiRequest>
) => {
	const res = new ApiResponse();
	await handler(req as ApiRequest, res);
	const out = res.toResponse();
	return { status: out.status, body: await out.json() };
};

beforeEach(() => {
	vi.clearAllMocks();
	db.rows = [{ fullname: "Ada", message: "hi" }];
	db.saves.length = 0;
	db.sorts.length = 0;
});

describe("ISS-0005: the agent's feedback list works", () => {
	it("returns the messages and the paging info (it used to throw `filtering is not a function`)", async () => {
		const { getAllMessages } =
			await import("@/server/modules/feedback/feedback.controller");
		const r = await run(getAllMessages, { query: { page: "1", limit: "10" } });
		expect(r.status).toBe(200);
		expect(r.body.data).toEqual(db.rows);
		expect(r.body.paginate).toBeDefined();
		expect(db.sorts).toEqual(["-createdAt"]); // newest first, like the other lists
	});
});

describe("ISS-0006: a failing mail send is answered with a 400, not a crash", () => {
	const send = async () => {
		const { createMessage } =
			await import("@/server/modules/feedback/feedback.controller");
		return run(createMessage, {
			body: { fullname: "Ada", email: "ada@x.test", message: "hello" },
		});
	};

	it("answers 400 with the mail error and saves nothing", async () => {
		db.mail.mockRejectedValue(new Error("smtp down"));
		const r = await send();
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("smtp down");
		expect(db.saves).toHaveLength(0);
	});

	it("a delivered message is saved and acknowledged", async () => {
		db.mail.mockResolvedValue(undefined);
		const r = await send();
		expect(r.status).toBe(200);
		expect(db.saves).toEqual([
			{ fullname: "Ada", email: "ada@x.test", message: "hello" },
		]);
	});
});
