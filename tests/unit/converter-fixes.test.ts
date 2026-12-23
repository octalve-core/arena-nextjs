import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";

// ISS-0004 (min/max validation threw before errArr existed) and ISS-0007 (addNumber's cleanup referenced a
// variable that was out of scope and the wrong model). Models are in-memory fakes: no database.
const db = vi.hoisted(() => ({
	usecase: [] as any[],
	conversionFindOne: vi.fn(),
	conversionDelete: vi.fn(),
	conversionSave: vi.fn(),
	converterDelete: vi.fn(),
}));

vi.mock("@/server/repositories/config.repository", () => ({
	configRepository: {
		useCase: async () => db.usecase?.[0],
		useCases: async () => db.usecase,
	},
}));
vi.mock("@/server/repositories/conversion-number.repository", () => ({
	conversionNumberRepository: {
		findByNetwork: db.conversionFindOne,
		build: (data: any) => ({ _id: "c1", ...data }),
		save: async (doc: any) => {
			await db.conversionSave();
			return doc;
		},
		remove: db.conversionDelete,
	},
}));
vi.mock("@/server/repositories/airtime-converter.repository", () => ({
	airtimeConverterRepository: {
		remove: db.converterDelete,
		nextSerial: async () => "SN-1",
		build: (data: any) => ({ _id: "a1", ...data }),
		save: async (doc: any) => doc,
	},
}));

const run = async (
	handler: (req: ApiRequest, res: ApiResponse) => Promise<unknown>,
	req: Partial<ApiRequest>
) => {
	const res = new ApiResponse();
	await handler(req as ApiRequest, res);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};

beforeEach(() => {
	vi.clearAllMocks();
	db.usecase = [
		{ airtimeToCash: "enable", airtimeToCashMini: 100, airtimeToCashMax: 5000 },
	];
});

describe("ISS-0004: addConversion reports amount limits as a 400", () => {
	const call = async (body: object) => {
		const { addConversion } =
			await import("@/server/modules/airtime/airtime-converter.controller");
		return run(addConversion, {
			body: { reference: "r", network: "mtn", credit_mode: "wallet", ...body },
			user: { _id: "u1" },
			userDomain: "live",
		});
	};

	it("below the minimum: 400 with the minimum message (it used to throw before errArr existed)", async () => {
		const r = await call({ amount: 50 });
		expect(r.status).toBe(400);
		expect(r.body.error).toEqual([
			expect.objectContaining({ param: "airtimeToCashMini" }),
		]);
		expect(r.body.error[0].msg).toMatch(
			/^Minimum amount that can be initiated is NGN 100\.00/
		);
	});

	it("above the maximum: 400 with the maximum message", async () => {
		const r = await call({ amount: 9000 });
		expect(r.status).toBe(400);
		expect(r.body.error).toEqual([
			expect.objectContaining({ param: "airtimeToCashMax" }),
		]);
	});

	it("limit errors and the missing bank fields are reported together", async () => {
		const r = await call({ amount: 50, credit_mode: "bank" });
		expect(r.status).toBe(400);
		expect(r.body.error.map((e: any) => e.param)).toEqual([
			"airtimeToCashMini",
			"bank_name",
			"account_number",
			"account_name",
		]);
	});
});

describe("ISS-0007: addNumber cleans up the right record when saving fails", () => {
	const call = async () => {
		const { addNumber } =
			await import("@/server/modules/airtime/airtime-converter.controller");
		return run(addNumber, {
			body: { network: "mtn", telephone: "08031234567", percentage: 80 },
			user: { _id: "u1" },
			userDomain: "live",
		});
	};

	it("reports the real error (not 'newConversion is not defined') and deletes from ConversionNumber", async () => {
		db.conversionFindOne.mockResolvedValue(null);
		db.conversionSave.mockRejectedValue(new Error("db down"));
		const r = await call();
		expect(r.status).toBe(500);
		expect(r.body.error[0].msg).toBe("Server Error: db down");
		expect(db.conversionDelete).toHaveBeenCalledWith("c1");
		expect(db.converterDelete).not.toHaveBeenCalled();
	});

	it("a successful add deletes nothing", async () => {
		db.conversionFindOne.mockResolvedValue(null);
		db.conversionSave.mockResolvedValue(undefined);
		const r = await call();
		expect(r.status).toBe(200);
		expect(r.body.data).toMatchObject({
			network: "MTN",
			telephone: "08031234567",
		});
		expect(db.conversionDelete).not.toHaveBeenCalled();
	});

	it("a network that already has a number is refused", async () => {
		db.conversionFindOne.mockResolvedValue({ _id: "x" });
		expect((await call()).status).toBe(400);
	});
});
