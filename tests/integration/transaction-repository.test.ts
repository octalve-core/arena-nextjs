import { afterAll, beforeAll, beforeEach, describe, vi } from "vitest";
import mongoose from "mongoose";
import { dataModel } from "../support/data";
import {
	transactionRepositoryContract,
	type TransactionWorld,
} from "../contracts/transaction-repository.contract";

// The transaction repository against a real MongoDB; its cases are the contract
// (tests/contracts/transaction-repository.contract.ts), which the PostgreSQL implementation passes too.
const DB = `arena_it_transaction_repo_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);

let world: TransactionWorld;
let User: any, Transaction: any;
let n = 0;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	const { transactionRepository } =
		await import("@/server/repositories/transaction.repository");
	[User, Transaction] = await Promise.all([
		dataModel("user"),
		dataModel("transaction"),
	]);
	world = {
		repo: transactionRepository,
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
		backdate: async (id, createdAt) => {
			await Transaction.collection.updateOne(
				{ _id: new mongoose.Types.ObjectId(String(id)) },
				{ $set: { createdAt } }
			);
		},
		count: () => Transaction.countDocuments(),
	};
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const model of [User, Transaction]) await model.deleteMany({});
});

describe("transactionRepository (real MongoDB)", () => {
	transactionRepositoryContract(() => world);
});
