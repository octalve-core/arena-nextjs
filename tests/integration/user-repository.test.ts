import { afterAll, beforeAll, beforeEach, describe, vi } from "vitest";
import mongoose from "mongoose";
import { dataModel } from "../support/data";
import {
	userRepositoryContract,
	type UserWorld,
} from "../contracts/user-repository.contract";

// The user repository against a real MongoDB; its cases are the contract
// (tests/contracts/user-repository.contract.ts), which the PostgreSQL implementation passes too.
const DB = `arena_it_user_repo_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);

let world: UserWorld;
let User: any, Wallet: any, Content: any;
let n = 0;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	const { userRepository } =
		await import("@/server/repositories/user.repository");
	[User, Wallet, Content] = await Promise.all([
		dataModel("user"),
		dataModel("wallet"),
		dataModel("content"),
	]);
	await Promise.all([User.init(), Wallet.init()]);
	world = {
		repo: userRepository,
		newWallet: async (user, walletId) =>
			String(
				(
					await Wallet.create({
						user,
						wallet_id: walletId,
						wallet_pin: "$2a$pin",
					})
				)._id
			),
		newContent: async user =>
			String(
				(
					await Content.create({
						user,
						url: "https://img.example.test/a.jpg",
						id: `asset${++n}`,
						type: "image",
						format: "jpg",
					})
				)._id
			),
		backdate: async (id, createdAt) => {
			await User.collection.updateOne(
				{ _id: new mongoose.Types.ObjectId(String(id)) },
				{ $set: { createdAt } }
			);
		},
		countUsers: () => User.countDocuments(),
		countWallets: () => Wallet.countDocuments(),
	};
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const model of [User, Wallet, Content]) await model.deleteMany({});
});

describe("userRepository (real MongoDB)", () => {
	userRepositoryContract(() => world);
});
