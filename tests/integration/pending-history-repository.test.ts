import { afterAll, beforeAll, beforeEach, describe, vi } from "vitest";
import mongoose from "mongoose";
import { dataModel } from "../support/data";
import {
	pendingHistoryRepositoryContract,
	type PendingWorld,
} from "../contracts/pending-history-repository.contract";

// The pending-history repository against a real MongoDB; its cases are the contract
// (tests/contracts/pending-history-repository.contract.ts), which the PostgreSQL implementation passes too.
const DB = `arena_it_pending_repo_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);

let world: PendingWorld;
let User: any, History: any, Pending: any;
let n = 0;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	const { pendingHistoryRepository } =
		await import("@/server/repositories/pending-history.repository");
	[User, History, Pending] = await Promise.all([
		dataModel("user"),
		dataModel("wallet-history"),
		dataModel("pending-history"),
	]);
	await Pending.init(); // the unique index on the funding key
	world = {
		repo: pendingHistoryRepository,
		newUser: async (overrides = {}) => {
			n += 1;
			return String(
				(
					await User.create({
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
		newHistory: async (user, fields = {}) =>
			String((await History.create({ user, ...fields }))._id),
		backdate: async (id, createdAt) => {
			await Pending.collection.updateOne(
				{ _id: new mongoose.Types.ObjectId(String(id)) },
				{ $set: { createdAt } }
			);
		},
		count: () => Pending.countDocuments(),
	};
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const model of [User, History, Pending]) await model.deleteMany({});
});

describe("pendingHistoryRepository (real MongoDB)", () => {
	pendingHistoryRepositoryContract(() => world);
});
