import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	db,
	insertUser,
	insertWallet,
	newId,
	resetDatabase,
} from "../support/postgres";
import {
	peopleRecordsContract,
	type PeopleWorld,
} from "../contracts/people-records.contract";

// The notification, referral, bonus, webhook and become-agent repositories on PostgreSQL: the same cases as
// MongoDB's, then what only SQL adds or must refuse.
let repos: Pick<
	PeopleWorld,
	"notification" | "referral" | "bonus" | "webhook" | "becomeAgent"
>;
let disconnectPrisma: () => Promise<void>;
let n = 0;

const world: PeopleWorld = {
	get notification() {
		return repos.notification;
	},
	get referral() {
		return repos.referral;
	},
	get bonus() {
		return repos.bonus;
	},
	get webhook() {
		return repos.webhook;
	},
	get becomeAgent() {
		return repos.becomeAgent;
	},
	newUser: async (overrides = {}) => {
		const user = await insertUser({
			bvn: `22222222222${++n}`,
			password: "$2a$secret",
			token: "CODE-123",
			...overrides,
		});
		const wallet = await insertWallet({ userId: user.id });
		await db.user.update({
			where: { id: user.id },
			data: { walletId: wallet.id },
		});
		return user.id;
	},
	newTransaction: async (user, fields = {}) =>
		(
			await db.transaction.create({
				data: {
					id: newId(),
					userId: user,
					reference: `REF${++n}`,
					amount: 100,
					...fields,
				},
			})
		).id,
	giveAvatar: async user => {
		const picture = await db.content.create({
			data: {
				id: newId(),
				userId: user,
				url: "https://img.example.test/a.jpg",
				assetId: `asset${++n}`,
				type: "image",
				format: "jpg",
			},
		});
		await db.user.update({
			where: { id: user },
			data: { avatarId: picture.id },
		});
		return picture.id;
	},
	removeUser: async user => {
		await db.wallet.deleteMany({ where: { userId: user } });
		await db.user.delete({ where: { id: user } });
	},
	backdate: async (model, id, at) => {
		const table = {
			notification: db.notification,
			referral: db.referral,
			bonus: db.bonus,
			becomeAgent: db.becomeAgent,
		}[model] as any;
		await table.update({ where: { id: String(id) }, data: { createdAt: at } });
	},
	count: model => (db as any)[model].count(),
};

beforeAll(async () => {
	process.env.DATA_STORE_CORE = "postgres";
	repos = {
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
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
});
afterAll(async () => {
	delete process.env.DATA_STORE_CORE;
	await disconnectPrisma();
});
beforeEach(resetDatabase);

describe("people records (real PostgreSQL)", () => {
	peopleRecordsContract(() => world);
});

describe("what PostgreSQL adds", () => {
	it("twenty people added to the readers at the same moment are ALL kept (a text array append is one statement)", async () => {
		const from = await world.newUser();
		const readers = await Promise.all(
			Array.from({ length: 20 }, () => world.newUser())
		);
		const made = await repos.notification.create({
			user: from,
			recipients: readers,
			message: "m",
		});
		await Promise.all(
			readers.map(r => repos.notification.addReader(made, "isRead", r))
		);
		const now = await repos.notification.findById(made._id);
		expect([...now.isRead].sort()).toEqual([...readers].sort());
	});

	it("an id that is not an id names nobody: lookups answer null, nothing is changed", async () => {
		const from = await world.newUser();
		const made = await repos.notification.create({
			user: from,
			recipients: [from],
			message: "m",
		});
		for (const bad of ["nobody", "", {}, { $ne: "" }, 12, null, undefined]) {
			expect(await repos.notification.findById(bad)).toBeNull();
			expect(
				await repos.notification.findAddressedTo(made._id, bad)
			).toBeNull();
			expect(
				await repos.notification.addReader({ _id: bad }, "isRead", from)
			).toBeNull();
			expect(
				await repos.notification.addReader(made, "isRead", bad)
			).toBeNull();
			expect(await repos.referral.findByUser(bad)).toBeNull();
			expect(await repos.becomeAgent.findById(bad)).toBeNull();
			expect(await repos.becomeAgent.respond(bad, "approved")).toBeNull();
			expect(await repos.webhook.forTransaction(bad, bad)).toBeNull();
		}
		expect((await repos.notification.findById(made._id)).isRead).toEqual([]);
		expect((await repos.notification.pageIncoming("nobody", {})).total).toBe(0);
	});

	it("the list that addReader writes to comes from a fixed list: an unknown one changes nothing and cannot reach a statement", async () => {
		const from = await world.newUser();
		const made = await repos.notification.create({
			user: from,
			recipients: [from],
			message: "m",
		});
		expect(
			await repos.notification.addReader(
				made,
				"is_read = array[]::text[]; DROP TABLE notifications; --" as any,
				from
			)
		).toBeNull();
		expect(await db.notification.count()).toBe(1);
	});

	it("a sort the pages do not offer is ignored, and the page size is capped", async () => {
		const from = await world.newUser();
		await repos.notification.create({
			user: from,
			recipients: [from],
			message: "a",
		});
		await repos.notification.create({
			user: from,
			recipients: [from],
			message: "b",
		});
		for (const sort of [
			"message",
			"-userId",
			"constructor",
			"id; DROP TABLE notifications",
		]) {
			const page = await repos.notification.pageIncoming(from, {
				sort,
				limit: 1e9,
			});
			expect(page.total).toBe(2);
			expect(page.data).toHaveLength(2);
		}
		expect(await db.notification.count()).toBe(2);
	});

	it("an amount must be a finite number; a list must be a list of ids", async () => {
		const agent = await world.newUser();
		for (const amount of [NaN, Infinity, "abc"])
			await expect(
				repos.bonus.create({ user: agent, title: "t", amount })
			).rejects.toThrow(/finite number/);
		await expect(
			repos.bonus.create({
				user: agent,
				title: "t",
				amount: 1,
				recipients: "x",
			})
		).rejects.toThrow(/must be a list/);
		await expect(
			repos.bonus.create({
				user: agent,
				title: "t",
				amount: 1,
				recipients: ["nobody"],
			})
		).rejects.toThrow(/must hold ids/);
		expect(await db.bonus.count()).toBe(0);
	});

	it("a request's answer inside a unit of work is undone with it; a second answer waits for the first", async () => {
		const user = await world.newUser();
		const made = await repos.becomeAgent.create({
			user,
			businessName: "Acme",
			stateOfResidence: "Lagos",
			privilege: "reseller",
		});
		const { inTransaction } = await import("@/server/lib/transaction");
		await expect(
			inTransaction(async () => {
				expect(
					await repos.becomeAgent.respond(made._id, "approved")
				).not.toBeNull();
				throw new Error("undo");
			})
		).rejects.toThrow("undo");
		expect((await repos.becomeAgent.findById(made._id)).statusText).toBe(
			"pending"
		);
		const first = inTransaction(async () => {
			const won = await repos.becomeAgent.respond(made._id, "approved");
			await new Promise(r => setTimeout(r, 300));
			return won;
		});
		await new Promise(r => setTimeout(r, 50));
		const second = await inTransaction(async () =>
			repos.becomeAgent.respond(made._id, "declined")
		);
		expect(await first).not.toBeNull();
		expect(second).toBeNull();
		expect((await repos.becomeAgent.findById(made._id)).statusText).toBe(
			"approved"
		);
	});

	it("deleting a person who asked takes their request (cascade); a referral goes with either person", async () => {
		const boss = await world.newUser();
		const ada = await world.newUser();
		await repos.referral.create(ada, boss);
		await repos.becomeAgent.create({
			user: ada,
			businessName: "B",
			stateOfResidence: "L",
			privilege: "reseller",
		});
		await world.removeUser(ada);
		expect(await db.referral.count()).toBe(0);
		expect(await db.becomeAgent.count()).toBe(0);
	});
});
