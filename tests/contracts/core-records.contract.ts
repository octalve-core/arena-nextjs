// What the content, conversion-number, airtime-converter and education repositories must do on whichever database
// answers (ADR 0015, rule 2). Run by tests/integration/core-records-repositories.test.ts (MongoDB) and
// tests/postgres/core-records-repositories.test.ts (PostgreSQL).
import { describe, expect, it } from "vitest";
import type { AirtimeConverterRepository } from "@/server/repositories/airtime-converter.repository";
import type { ContentRepository } from "@/server/repositories/content.repository";
import type { ConversionNumberRepository } from "@/server/repositories/conversion-number.repository";
import type { EducationRepository } from "@/server/repositories/education.repository";

export interface CoreWorld {
	content: ContentRepository;
	conversionNumber: ConversionNumberRepository;
	airtimeConverter: AirtimeConverterRepository;
	education: EducationRepository;
	newUser(overrides?: Record<string, any>): Promise<string>;
	/** A stock PIN for a plan. */
	newPin(plan: string, fields?: Record<string, any>): Promise<string>;
	/** The content record as the database holds it (null when there is none). */
	rawContent(id: string): Promise<Record<string, any> | null>;
	/** A pin as the database holds it. */
	rawPin(id: string): Promise<Record<string, any> | null>;
	backdate(
		model: "airtimeConverter" | "educationPlan",
		id: unknown,
		at: Date
	): Promise<void>;
	count(
		model: "content" | "conversionNumber" | "airtimeConverter" | "educationPlan"
	): Promise<number>;
}

const text = (value: unknown) => String(value);
const json = (value: unknown) => JSON.parse(JSON.stringify(value));
const SECRET = /\$2a\$secret|CODE-123|22222222222|"password"|"token"|"bvn"/;
const nobody = "a".repeat(24);

export function coreRecordsContract(world: () => CoreWorld) {
	const w = () => world();

	describe("content (where an uploaded file lives)", () => {
		const repo = () => w().content;
		it("saves a file record and answers with its id; the host's id is kept apart from the record's", async () => {
			const user = await w().newUser();
			const id = text(
				await repo().create({
					user,
					url: "https://img.example.test/a.jpg",
					id: "cloud/abc",
					name: "a",
					format: "png",
				})
			);
			expect(id).toMatch(/^[0-9a-f]{24}$/);
			expect(id).not.toBe("cloud/abc");
			const raw = await w().rawContent(id);
			expect(raw).toMatchObject({
				url: "https://img.example.test/a.jpg",
				type: "image",
				format: "png",
				name: "a",
			});
			expect(text(raw!.assetId ?? raw!.id)).toBe("cloud/abc");
		});

		it("refuses a file without a url or a host id", async () => {
			await expect(repo().create({ id: "x" })).rejects.toBeTruthy();
			await expect(repo().create({ url: "u" })).rejects.toBeTruthy();
			expect(await w().count("content")).toBe(0);
		});

		it("says whose it is and what it belongs to; answers with the record after; nobody is null", async () => {
			const user = await w().newUser();
			const owner = await w().newUser();
			const id = text(await repo().create({ url: "u", id: "x" }));
			const assigned = await repo().assign(id, owner);
			expect(text(assigned.user)).toBe(owner);
			expect(text(assigned.reference)).toBe(owner);
			const attached = await repo().attach(id, { reference: "ABC", user });
			expect(attached.reference).toBe("ABC");
			expect(text(attached.user)).toBe(user);
			expect(await repo().assign(nobody, owner)).toBeNull();
			expect(await repo().attach(nobody, { reference: "x", user })).toBeNull();
		});

		it("removes a file record, once", async () => {
			const id = text(await repo().create({ url: "u", id: "x" }));
			expect(text((await repo().remove(id))._id)).toBe(id);
			expect(await repo().remove(id)).toBeNull();
			expect(await w().rawContent(id)).toBeNull();
		});
	});

	describe("the numbers customers send airtime to", () => {
		const repo = () => w().conversionNumber;
		const add = async (network: string, fields: Record<string, any> = {}) => {
			const doc = repo().build({
				telephone: "08011112222",
				percentage: "80",
				network,
				...fields,
			});
			await repo().save(doc);
			return doc;
		};

		it("a built number has its id before it is saved, and the saved one is filled in (dates, defaults, trimmed text)", async () => {
			const user = await w().newUser();
			const doc = repo().build({
				telephone: " 0801 ",
				percentage: " 75 ",
				network: "MTN",
				user,
			});
			expect(text(doc._id)).toMatch(/^[0-9a-f]{24}$/);
			const id = text(doc._id);
			await repo().save(doc);
			expect(text(doc._id)).toBe(id);
			expect(doc).toMatchObject({
				telephone: "0801",
				percentage: "75",
				network: "MTN",
				domain: "live",
			});
			expect(doc.createdAt).toBeInstanceOf(Date);
			expect(json(doc)).toMatchObject({ telephone: "0801", network: "MTN" });
			expect(text((await repo().findById(id)).user)).toBe(user);
		});

		it("a number that was built and never saved is not stored, and can be removed by its id all the same", async () => {
			const doc = repo().build({
				telephone: "1",
				percentage: "1",
				network: "AIRTEL",
			});
			expect(await repo().findById(doc._id)).toBeNull();
			expect(await repo().remove(doc._id)).toBeNull();
			expect(await w().count("conversionNumber")).toBe(0);
		});

		it("one number per network; the network is found in any letter case; a missing field is refused", async () => {
			await add("GLO");
			await expect(add("GLO")).rejects.toBeTruthy();
			expect((await repo().findByNetwork("glo")).network).toBe("GLO");
			expect(await repo().findByNetwork("MTN")).toBeNull();
			await expect(
				repo().save(repo().build({ telephone: "1", network: "X" }))
			).rejects.toBeTruthy();
			expect(await w().count("conversionNumber")).toBe(1);
		});

		it("updates and answers with the number after; lists them all without who added them", async () => {
			const user = await w().newUser();
			const mtn = await add("MTN", { user });
			await add("AIRTEL");
			const after = await repo().update(mtn._id, { percentage: "90" });
			expect(after).toMatchObject({
				percentage: "90",
				telephone: "08011112222",
			});
			expect(await repo().update(nobody, { percentage: "1" })).toBeNull();
			const all = await repo().listPublic();
			expect(all.map(n => n.network).sort()).toEqual(["AIRTEL", "MTN"]);
			expect(all.every(n => !("user" in json(n)))).toBe(true);
			expect(text((await repo().remove(mtn._id))._id)).toBe(text(mtn._id));
			expect(await repo().remove(mtn._id)).toBeNull();
		});
	});

	describe("airtime-to-cash conversion requests", () => {
		const repo = () => w().airtimeConverter;
		let n = 0;
		const ask = async (user: string, fields: Record<string, any> = {}) => {
			n += 1;
			const doc = repo().build({
				reference: `REF${n}`,
				item_id: `AC|01|${n}`,
				network: "MTN",
				amount: 1000,
				returnAmount: 800,
				user,
				...fields,
			});
			await repo().save(doc);
			return doc;
		};

		it("a built request has its id before it is saved, defaults when saved, and money as numbers", async () => {
			const user = await w().newUser();
			const doc = repo().build({
				reference: "R",
				item_id: "AC|1",
				network: "MTN",
				amount: 1000.5,
				returnAmount: 800.25,
				user,
			});
			const id = text(doc._id);
			await repo().save(doc);
			expect(text(doc._id)).toBe(id);
			expect(doc).toMatchObject({
				amount: 1000.5,
				returnAmount: 800.25,
				status: false,
				statusText: "pending",
				reason: "",
				credit_mode: "bank",
				domain: "live",
				channel: "auth",
			});
			expect(await repo().findById(id)).toMatchObject({
				amount: 1000.5,
				returnAmount: 800.25,
			});
		});

		it("refuses a request without what it needs, and a second with the same item id", async () => {
			const user = await w().newUser();
			for (const missing of [
				"reference",
				"item_id",
				"network",
				"amount",
				"returnAmount",
			]) {
				const doc = repo().build({
					reference: "R",
					item_id: `X-${missing}`,
					network: "MTN",
					amount: 1,
					returnAmount: 1,
					user,
					[missing]: undefined,
				});
				await expect(repo().save(doc)).rejects.toBeTruthy();
			}
			await ask(user, { item_id: "SAME" });
			await expect(ask(user, { item_id: "SAME" })).rejects.toBeTruthy();
			expect(await w().count("airtimeConverter")).toBe(1);
		});

		it("a page of them, all or one person's, newest first, with who asked and no secret", async () => {
			const ada = await w().newUser({ firstName: "Ada", lastName: "Obi" });
			const bob = await w().newUser({ firstName: "Bob" });
			const a1 = await ask(ada);
			const a2 = await ask(ada);
			const b1 = await ask(bob);
			for (const [d, day] of [
				[a1, 1],
				[b1, 2],
				[a2, 3],
			] as const)
				await w().backdate("airtimeConverter", d._id, new Date(2025, 0, day));
			const all = await repo().pageOf({}, {});
			expect(all.total).toBe(3);
			expect(all.data.map(r => text(r._id))).toEqual(
				[a2, b1, a1].map(d => text(d._id))
			);
			expect(all.data[0].user).toMatchObject({
				firstName: "Ada",
				lastName: "Obi",
			});
			expect(Object.keys(json(all.data[0].user)).sort()).toEqual(
				["_id", "email", "firstName", "lastName", "telephone"].sort()
			);
			expect(JSON.stringify(all)).not.toMatch(SECRET);
			expect((await repo().pageOf({ user: bob }, {})).total).toBe(1);
			expect(
				(await repo().pageOf({ user: ada }, { limit: 1, page: 2 })).data.map(
					r => text(r._id)
				)
			).toEqual([text(a1._id)]);
			expect((await repo().pageOf({}, { sort: "amount" })).total).toBe(3);
			expect(text((await repo().findDetailed(a1._id)).user._id)).toBe(ada);
			expect(await repo().findDetailed(nobody)).toBeNull();
		});

		it("declining answers with the request after; completing is a claim: once, and the answer is the request as it was", async () => {
			const user = await w().newUser();
			const declined = await ask(user);
			expect(await repo().decline(declined._id, "no airtime")).toMatchObject({
				status: false,
				statusText: "declined",
				reason: "no airtime",
			});
			const done = await ask(user);
			const was = await repo().complete(done._id);
			expect(was).toMatchObject({ status: false, statusText: "pending" });
			expect(await repo().findById(done._id)).toMatchObject({
				status: true,
				statusText: "delivered",
			});
			expect(await repo().complete(done._id)).toBeNull();
			expect(await repo().complete(nobody)).toBeNull();
			// an answered request takes no second answer, whichever the first was
			expect(await repo().complete(declined._id)).toBeNull();
			expect(await repo().decline(declined._id, "again")).toBeNull();
			expect(await repo().decline(done._id, "too late")).toBeNull();
			expect(await repo().findById(done._id)).toMatchObject({
				statusText: "delivered",
			});
			const back = await repo().reopen(done._id, "pending");
			expect(back).toMatchObject({ status: true, statusText: "delivered" });
			expect(await repo().findById(done._id)).toMatchObject({
				status: false,
				statusText: "pending",
			});
			expect(await repo().complete(done._id)).not.toBeNull();
		});

		it("twenty completions at the same moment: exactly one pays out", async () => {
			const user = await w().newUser();
			const doc = await ask(user);
			const results = await Promise.all(
				Array.from({ length: 20 }, () => repo().complete(doc._id))
			);
			expect(results.filter(Boolean)).toHaveLength(1);
		});

		it("the next serial follows the highest of that person's recent requests in its category", async () => {
			const ada = await w().newUser();
			const bob = await w().newUser();
			await ask(ada, { item_id: "AC|01|s" });
			await ask(ada, { item_id: "AC|04|s" });
			await ask(bob, { item_id: "AC|20|s" });
			const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
			expect(
				await repo().nextSerial("AC", { user: ada, createdAt: { $gte: since } })
			).toMatch(/^AC\|05\|\d{14}(AM|PM)\d{3}$/);
			expect(await repo().nextSerial("AC", { user: bob })).toMatch(/^AC\|21\|/);
		});
	});

	describe("education: plans and the stock of PINs", () => {
		const repo = () => w().education;
		const plan = (fields: Record<string, any> = {}) =>
			repo().createPlan({ type: "WAEC", price: "3500", ...fields });

		it("keeps what it is given, prices as text, and gives the rest its defaults", async () => {
			const made = await plan({ resellerPrice: "3300", topuserPrice: "3200" });
			expect(made).toMatchObject({
				type: "WAEC",
				price: "3500",
				resellerPrice: "3300",
				topuserPrice: "3200",
				domain: "live",
				enabler: "enable",
			});
			const bare = await plan({ type: "NECO" });
			expect(bare.resellerPrice).toBe("");
			expect(bare.topuserPrice).toBe("");
			expect(await repo().findPlanById(bare._id)).toMatchObject({
				resellerPrice: "",
				topuserPrice: "",
				price: "3500",
			});
			await expect(repo().createPlan({ price: "1" })).rejects.toBeTruthy();
			await expect(repo().createPlan({ type: "X" })).rejects.toBeTruthy();
		});

		it("a plan shows its picture (url, type, format, name), and a list trims what the API channel shows", async () => {
			const picture = text(
				await w().content.create({
					url: "https://img.example.test/p.png",
					id: "p1",
					name: "pic",
					format: "png",
				})
			);
			const withPic = await plan({ type: "JAMB", image: picture });
			expect(withPic.image).toMatchObject({
				url: "https://img.example.test/p.png",
				type: "image",
				format: "png",
				name: "pic",
			});
			expect(text(withPic.image._id)).toBe(picture);
			const found = await repo().findPlanById(withPic._id);
			expect(found.image.url).toBe("https://img.example.test/p.png");
			const trimmed = await repo().listPlans(true);
			expect(Object.keys(json(trimmed[0])).sort()).toEqual(
				["_id", "image", "price", "resellerPrice", "topuserPrice", "type"]
					.filter(k => k in json(trimmed[0]))
					.sort()
			);
			expect(trimmed[0].domain).toBeUndefined();
			expect((await repo().listPlans(false))[0].domain).toBe("live");
		});

		it("lists newest first; finds by id and domain, and by type; updates and answers after; removes once", async () => {
			const a = await plan({ type: "A" });
			const b = await plan({ type: "B", domain: "test" });
			await w().backdate("educationPlan", a._id, new Date(2025, 0, 1));
			await w().backdate("educationPlan", b._id, new Date(2025, 0, 2));
			expect((await repo().listPlans(false)).map(p => p.type)).toEqual([
				"B",
				"A",
			]);
			expect(text((await repo().findPlan(a._id, "live"))._id)).toBe(
				text(a._id)
			);
			expect(await repo().findPlan(a._id, "test")).toBeNull();
			expect(text((await repo().findPlanByType("B"))._id)).toBe(text(b._id));
			expect(await repo().findPlanByType("Z")).toBeNull();
			expect(
				await repo().updatePlan(a._id, { price: "4000", enabler: "disable" })
			).toMatchObject({ price: "4000", enabler: "disable", type: "A" });
			expect(await repo().updatePlan(nobody, { price: "1" })).toBeNull();
			expect(text((await repo().removePlan(a._id))._id)).toBe(text(a._id));
			expect(await repo().removePlan(a._id)).toBeNull();
			expect(await repo().findPlanById(a._id)).toBeNull();
		});

		it("the stock of a plan that nobody has been given yet, for a domain", async () => {
			const p = await plan();
			const other = await plan({ type: "NECO" });
			const mine = await w().newPin(text(p._id), { pin: "AAA" });
			await w().newPin(text(p._id), { pin: "BBB", isBought: true });
			await w().newPin(text(p._id), { pin: "CCC", domain: "test" });
			await w().newPin(text(other._id), { pin: "DDD" });
			const stock = await repo().findUnsoldPins(p._id, "live");
			expect(stock.map(x => x.pin)).toEqual(["AAA"]);
			expect(text(stock[0]._id)).toBe(mine);
			expect(text(stock[0].type)).toBe(text(p._id));
			expect(await repo().findUnsoldPins(nobody, "live")).toEqual([]);
		});

		it("marks PINs as given, only the ones still unsold, and says how many it got", async () => {
			const p = await plan();
			const buyer = await w().newUser();
			const a = await w().newPin(text(p._id), { pin: "A" });
			const b = await w().newPin(text(p._id), { pin: "B" });
			const taken = await w().newPin(text(p._id), { pin: "C", isBought: true });
			expect(await repo().markSold([a, b, taken], buyer)).toBe(2);
			expect(await w().rawPin(a)).toMatchObject({ isBought: true });
			expect(
				text(
					(await w().rawPin(a))!.boughtBy ?? (await w().rawPin(a))!.boughtById
				)
			).toBe(buyer);
			expect(await repo().markSold([a, b], buyer)).toBe(0);
			expect(await repo().markSold([], buyer)).toBe(0);
		});

		it("two buyers asking for the same PINs at the same moment: each PIN goes to one of them", async () => {
			const p = await plan();
			const x = await w().newUser();
			const y = await w().newUser();
			const pins = await Promise.all(
				Array.from({ length: 6 }, (_v, i) =>
					w().newPin(text(p._id), { pin: `P${i}` })
				)
			);
			const [gotX, gotY] = await Promise.all([
				repo().markSold(pins, x),
				repo().markSold(pins, y),
			]);
			expect(gotX + gotY).toBe(6);
		});
	});
}
