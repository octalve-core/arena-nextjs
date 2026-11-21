import { afterAll, beforeAll, beforeEach, describe, vi } from "vitest";
import mongoose from "mongoose";
import { dataModel } from "../support/data";
import {
	walletHistoryRepositoryContract,
	type HistoryWorld,
} from "../contracts/wallet-history-repository.contract";

// The wallet-history repository against a real MongoDB. The cases are its contract
// (tests/contracts/wallet-history-repository.contract.ts); the PostgreSQL implementation passes the same ones.
const DB = `arena_it_history_repo_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);

let world: HistoryWorld;
let User: any, Wallet: any, Transaction: any, History: any;
let n = 0;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	const { walletHistoryRepository } =
		await import("@/server/repositories/wallet-history.repository");
	[User, Wallet, Transaction, History] = await Promise.all([
		dataModel("user"),
		dataModel("wallet"),
		dataModel("transaction"),
		dataModel("wallet-history"),
	]);
	world = {
		repo: walletHistoryRepository,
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
		newTransaction: async (user, fields = {}) =>
			String(
				(
					await Transaction.create({
						user,
						reference: `REF${++n}`,
						amount: 100,
						...fields,
					})
				)._id
			),
		newWallet: async (user, walletId) => {
			const wallet = await Wallet.create({ user, wallet_id: walletId });
			await User.findByIdAndUpdate(user, { wallet: wallet._id });
		},
		backdate: async (id, createdAt) => {
			await History.collection.updateOne(
				{ _id: new mongoose.Types.ObjectId(String(id)) },
				{ $set: { createdAt } }
			);
		},
		count: () => History.countDocuments(),
	};
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const model of [User, Wallet, Transaction, History])
		await model.deleteMany({});
});

describe("walletHistoryRepository (real MongoDB)", () => {
	walletHistoryRepositoryContract(() => world);
});
