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
import { dataModel } from "../support/data";

// Atomicity is a database property, so it is tested against a real MongoDB with genuinely concurrent calls.
// (A fake that reads then writes would pass a test that real Mongo would fail.)
const DB = `arena_it_wallet_repo_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);

let walletRepository: typeof import("@/server/repositories/wallet.repository").walletRepository;
let Wallet: any;
const user = new mongoose.Types.ObjectId();

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	({ walletRepository } =
		await import("@/server/repositories/wallet.repository"));
	Wallet = await dataModel("wallet");
	await Wallet.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	await Wallet.deleteMany({});
	await Wallet.create({
		user,
		wallet_id: "W1",
		available: 1000,
		test_available: 500,
		commission: 0,
		test_commission: 0,
	});
});
const now = async () => (await Wallet.findOne({ user })).toObject();

describe("walletRepository (real MongoDB)", () => {
	it("ten concurrent debits of 300 against 1,000: exactly three succeed and the balance is 100, never negative", async () => {
		const results = await Promise.all(
			Array.from({ length: 10 }, () =>
				walletRepository.debit(user, "live", 300)
			)
		);
		expect(results.filter(Boolean)).toHaveLength(3);
		expect((await now()).available).toBe(100);
	});

	it("a debit larger than the balance changes nothing and returns null", async () => {
		expect(await walletRepository.debit(user, "live", 1001)).toBeNull();
		expect((await now()).available).toBe(1000);
	});

	it("concurrent credits and debits end at exactly the arithmetic result (no lost updates)", async () => {
		await Promise.all([
			...Array.from({ length: 20 }, () =>
				walletRepository.credit(user, "live", 10)
			),
			...Array.from({ length: 5 }, () =>
				walletRepository.debit(user, "live", 20)
			),
		]);
		expect((await now()).available).toBe(1000 + 200 - 100);
	});

	it("live and test balances and commissions are separate", async () => {
		await walletRepository.debit(user, "test", 200);
		await walletRepository.addCommission(user, "test", 7);
		await walletRepository.addCommission(user, "live", 3);
		expect(await now()).toMatchObject({
			available: 1000,
			test_available: 300,
			commission: 3,
			test_commission: 7,
		});
	});

	it("addCommission with a negative amount takes commission back", async () => {
		await walletRepository.addCommission(user, "live", 20);
		await walletRepository.addCommission(user, "live", -20);
		expect((await now()).commission).toBe(0);
	});
});
