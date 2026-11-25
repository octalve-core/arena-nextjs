import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, insertUser, newId, resetDatabase } from "../support/postgres";
import {
	coreRecordsContract,
	type CoreWorld,
} from "../contracts/core-records.contract";

// The content, conversion-number, airtime-converter and education repositories on PostgreSQL: the same cases as
// MongoDB's, then what only SQL adds or must refuse.
let repos: Pick<
	CoreWorld,
	"content" | "conversionNumber" | "airtimeConverter" | "education"
>;
let disconnectPrisma: () => Promise<void>;
let n = 0;

const world: CoreWorld = {
	get content() {
		return repos.content;
	},
	get conversionNumber() {
		return repos.conversionNumber;
	},
	get airtimeConverter() {
		return repos.airtimeConverter;
	},
	get education() {
		return repos.education;
	},
	newUser: async (overrides = {}) =>
		(
			await insertUser({
				bvn: `22222222222${++n}`,
				password: "$2a$secret",
				token: "CODE-123",
				...overrides,
			})
		).id,
	newPin: async (plan, fields = {}) =>
		(
			await db.educationPin.create({
				data: { id: newId(), typeId: plan, pin: `PIN${++n}`, ...fields },
			})
		).id,
	rawContent: async id => {
		const row = await db.content.findUnique({ where: { id } });
		return row;
	},
	rawPin: async id => db.educationPin.findUnique({ where: { id } }),
	backdate: async (model, id, at) => {
		await (db as any)[model].update({
			where: { id: String(id) },
			data: { createdAt: at },
		});
	},
	count: model => (db as any)[model].count(),
};

beforeAll(async () => {
	process.env.DATA_STORE_CORE = "postgres";
	repos = {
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
	};
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
});
afterAll(async () => {
	delete process.env.DATA_STORE_CORE;
	await disconnectPrisma();
});
beforeEach(resetDatabase);

describe("core records (real PostgreSQL)", () => {
	coreRecordsContract(() => world);
});

describe("what PostgreSQL adds", () => {
	it("a price must be a number, and is kept exact to two places", async () => {
		for (const price of ["abc", "", NaN, "12x"])
			await expect(
				repos.education.createPlan({ type: "X", price })
			).rejects.toThrow(/must be a number/);
		await expect(
			repos.education.createPlan({ type: "X", price: "1", resellerPrice: "x" })
		).rejects.toThrow(/must be a number/);
		const made = await repos.education.createPlan({
			type: "X",
			price: "1234.567",
		});
		expect(made.price).toBe("1234.57");
		expect(await db.educationPlan.count()).toBe(1);
	});

	it("a plan's picture that does not exist is refused; removing the picture clears it from the plan", async () => {
		await expect(
			repos.education.createPlan({ type: "X", price: "1", image: newId() })
		).rejects.toMatchObject({ code: "P2003" });
		const picture = String(await repos.content.create({ url: "u", id: "x" }));
		const plan = await repos.education.createPlan({
			type: "X",
			price: "1",
			image: picture,
		});
		await repos.content.remove(picture);
		expect(
			(await repos.education.findPlanById(plan._id)).image ?? null
		).toBeNull();
	});

	it("removing a plan leaves its PINs unattached, as before", async () => {
		const plan = await repos.education.createPlan({ type: "X", price: "1" });
		const pin = await world.newPin(String(plan._id));
		await repos.education.removePlan(plan._id);
		expect((await world.rawPin(pin))!.typeId).toBeNull();
	});

	it("an id that is no id names nobody; a list of PINs that holds what is no id gives none away", async () => {
		const plan = await repos.education.createPlan({ type: "X", price: "1" });
		const pin = await world.newPin(String(plan._id));
		const buyer = await world.newUser();
		for (const bad of ["nobody", "", {}, { $ne: "" }, 12, null, undefined]) {
			expect(await repos.education.findPlanById(bad)).toBeNull();
			expect(await repos.education.updatePlan(bad, { price: "5" })).toBeNull();
			expect(await repos.conversionNumber.findById(bad)).toBeNull();
			expect(await repos.airtimeConverter.complete(bad)).toBeNull();
			expect(await repos.content.assign(bad, buyer)).toBeNull();
		}
		expect(
			await repos.education.markSold([pin, "nobody", { $ne: "" }] as any, buyer)
		).toBe(1);
		expect(await repos.education.markSold([pin], "nobody")).toBe(0);
		expect(await repos.education.findPlanByType({ $ne: "" })).toBeNull();
		expect(
			await repos.conversionNumber.findByNetwork({ $ne: "" } as any)
		).toBeNull();
	});

	it("an airtime request for a person who does not exist is refused; money must be a finite number", async () => {
		const doc = repos.airtimeConverter.build({
			reference: "R",
			item_id: "I",
			network: "MTN",
			amount: 1,
			returnAmount: 1,
			user: newId(),
		});
		await expect(repos.airtimeConverter.save(doc)).rejects.toMatchObject({
			code: "P2003",
		});
		const bad = repos.airtimeConverter.build({
			reference: "R",
			item_id: "I2",
			network: "MTN",
			amount: NaN,
			returnAmount: 1,
		});
		await expect(repos.airtimeConverter.save(bad)).rejects.toThrow(
			/finite number/
		);
		expect(await db.airtimeConverter.count()).toBe(0);
	});

	it("an unsaved request saved inside a unit of work is undone with it", async () => {
		const user = await world.newUser();
		const { inTransaction } = await import("@/server/lib/transaction");
		const doc = repos.airtimeConverter.build({
			reference: "R",
			item_id: "UNDO",
			network: "MTN",
			amount: 1,
			returnAmount: 1,
			user,
		});
		await expect(
			inTransaction(async () => {
				await repos.airtimeConverter.save(doc);
				expect(await repos.airtimeConverter.complete(doc._id)).not.toBeNull();
				throw new Error("undo");
			})
		).rejects.toThrow("undo");
		expect(await db.airtimeConverter.count()).toBe(0);
	});

	it("a sort the page does not offer is ignored; the page size is capped", async () => {
		const user = await world.newUser();
		for (const i of [1, 2]) {
			const doc = repos.airtimeConverter.build({
				reference: `R${i}`,
				item_id: `I${i}`,
				network: "MTN",
				amount: i,
				returnAmount: i,
				user,
			});
			await repos.airtimeConverter.save(doc);
		}
		for (const sort of [
			"reference",
			"-userId",
			"constructor",
			"id; DROP TABLE airtime_converters",
		]) {
			const page = await repos.airtimeConverter.pageOf(
				{},
				{ sort, limit: 1e9 }
			);
			expect(page.total).toBe(2);
			expect(page.data).toHaveLength(2);
		}
		expect(await db.airtimeConverter.count()).toBe(2);
	});

	it("the built number's JSON shows what it is made of after saving (the response carries the saved record)", async () => {
		const doc = repos.conversionNumber.build({
			telephone: "1",
			percentage: "1",
			network: "MTN",
		});
		await repos.conversionNumber.save(doc);
		const sent = JSON.parse(JSON.stringify({ data: doc }));
		expect(sent.data).toMatchObject({ network: "MTN", domain: "live" });
		expect(sent.data.createdAt).toBeTruthy();
	});
});
