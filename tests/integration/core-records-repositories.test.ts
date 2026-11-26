import { afterAll, beforeAll, beforeEach, describe, vi } from "vitest";
import mongoose from "mongoose";
import { dataModel } from "../support/data";
import {
	coreRecordsContract,
	type CoreWorld,
} from "../contracts/core-records.contract";

// The content, conversion-number, airtime-converter and education repositories against a real MongoDB; their cases
// are the contract (tests/contracts/core-records.contract.ts), which the PostgreSQL implementations pass too.
const DB = `arena_it_core_repo_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);

let world: CoreWorld;
const M: Record<string, any> = {};
let n = 0;
const MODELS = {
	user: "user",
	content: "content",
	conversionNumber: "conversion-number",
	airtimeConverter: "airtime-converter",
	educationPlan: "education-plan",
	educationPin: "education-pin",
} as const;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	for (const [key, file] of Object.entries(MODELS))
		M[key] = await dataModel(file as any);
	await Promise.all([
		M.user.init(),
		M.conversionNumber.init(),
		M.airtimeConverter.init(),
	]);
	world = {
		content: (await import("@/server/repositories/content.repository"))
			.contentRepository,
		conversionNumber: (
			await import("@/server/repositories/conversion-number.repository")
		).conversionNumberRepository,
		airtimeConverter: (
			await import("@/server/repositories/airtime-converter.repository")
		).airtimeConverterRepository,
		education: (await import("@/server/repositories/education.repository"))
			.educationRepository,
		newUser: async (overrides = {}) => {
			n += 1;
			return String(
				(
					await M.user.create({
						firstName: "Ada",
						lastName: `Test${n}`,
						email: `ada${n}@example.test`,
						telephone: `0803000${String(n).padStart(4, "0")}`,
						bvn: "22222222222" + n,
						password: "$2a$secret",
						token: "CODE-123",
						...overrides,
					})
				)._id
			);
		},
		newPin: async (plan, fields = {}) =>
			String(
				(
					await M.educationPin.create({
						type: plan,
						pin: `PIN${++n}`,
						...fields,
					})
				)._id
			),
		rawContent: async id => (await M.content.findById(id))?.toObject() ?? null,
		rawPin: async id => (await M.educationPin.findById(id))?.toObject() ?? null,
		backdate: async (model, id, at) => {
			await M[model].collection.updateOne(
				{ _id: new mongoose.Types.ObjectId(String(id)) },
				{ $set: { createdAt: at } }
			);
		},
		count: model => M[model].countDocuments(),
	};
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const model of Object.values(M)) await model.deleteMany({});
});

describe("core records (real MongoDB)", () => {
	coreRecordsContract(() => world);
});
