import { afterAll, beforeAll, beforeEach, describe, vi } from "vitest";
import mongoose from "mongoose";
import { dataModel } from "../support/data";
import {
	peopleRecordsContract,
	type PeopleWorld,
} from "../contracts/people-records.contract";

// The notification, referral, bonus, webhook and become-agent repositories against a real MongoDB; their cases are
// the contract (tests/contracts/people-records.contract.ts), which the PostgreSQL implementations pass too.
const DB = `arena_it_people_repo_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);

let world: PeopleWorld;
const M: Record<string, any> = {};
let n = 0;
const MODELS = {
	user: "user",
	wallet: "wallet",
	content: "content",
	transaction: "transaction",
	notification: "notification",
	referral: "referral",
	bonus: "bonus",
	webhook: "webhook",
	becomeAgent: "become-agent",
} as const;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	for (const [key, file] of Object.entries(MODELS))
		M[key] = await dataModel(file as any);
	await Promise.all([M.user.init(), M.wallet.init(), M.referral.init()]);
	const repos = {
		notification: (
			await import("@/server/repositories/notification.repository")
		).notificationRepository,
		referral: (await import("@/server/repositories/referral.repository"))
			.referralRepository,
		bonus: (await import("@/server/repositories/bonus.repository"))
			.bonusRepository,
		webhook: (await import("@/server/repositories/webhook.repository"))
			.webhookRepository,
		becomeAgent: (await import("@/server/repositories/become-agent.repository"))
			.becomeAgentRepository,
	};
	world = {
		...repos,
		newUser: async (overrides = {}) => {
			n += 1;
			const user = await M.user.create({
				firstName: "Ada",
				lastName: `Test${n}`,
				email: `ada${n}@example.test`,
				telephone: `0803000${String(n).padStart(4, "0")}`,
				bvn: "22222222222" + n,
				password: "$2a$secret",
				token: "CODE-123",
				...overrides,
			});
			const wallet = await M.wallet.create({
				user: user._id,
				wallet_id: `W${n}`,
			});
			await M.user.findByIdAndUpdate(user._id, { wallet: wallet._id });
			return String(user._id);
		},
		newTransaction: async (user, fields = {}) =>
			String(
				(
					await M.transaction.create({
						user,
						reference: `REF${++n}`,
						amount: 100,
						...fields,
					})
				)._id
			),
		giveAvatar: async user => {
			const picture = await M.content.create({
				user,
				url: "https://img.example.test/a.jpg",
				id: `asset${++n}`,
				type: "image",
				format: "jpg",
			});
			await M.user.findByIdAndUpdate(user, { avatar: picture._id });
			return String(picture._id);
		},
		removeUser: async user => {
			await M.user.findByIdAndDelete(user);
		},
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

describe("people records (real MongoDB)", () => {
	peopleRecordsContract(() => world);
});
