import { afterAll, beforeAll, beforeEach, describe, vi } from "vitest";
import mongoose from "mongoose";
import { dataModel } from "../support/data";
import {
	walletRepositoryContract,
	type WalletWorld,
} from "../contracts/wallet-repository.contract";

// Atomicity is a database property, so it is tested against a real MongoDB with genuinely concurrent calls.
// (A fake that reads then writes would pass a test that real Mongo would fail.) The cases are the wallet repository's
// contract (tests/contracts/wallet-repository.contract.ts), which the PostgreSQL implementation passes too
// (tests/postgres/wallet-repository.test.ts).
const DB = `arena_it_wallet_repo_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);

let world: WalletWorld;
let Wallet: any;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	const { walletRepository } =
		await import("@/server/repositories/wallet.repository");
	Wallet = await dataModel("wallet");
	await Wallet.init();
	world = {
		repo: walletRepository,
		newUser: async () => new mongoose.Types.ObjectId(),
		seed: async (user, fields = {}) => {
			await Wallet.create({
				user,
				wallet_id: `W${new mongoose.Types.ObjectId()}`,
				...fields,
			});
		},
		stored: async user => (await Wallet.findOne({ user }))?.toObject() ?? null,
		count: () => Wallet.countDocuments(),
	};
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	await Wallet.deleteMany({});
});

describe("walletRepository (real MongoDB)", () => {
	walletRepositoryContract(() => world);
});
