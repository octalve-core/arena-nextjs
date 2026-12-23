import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, insertUser, newId, resetDatabase } from "../support/postgres";

// The settings, use case, data plan, FAQ, contact, API key, activity, idempotency, setup lock, card, manual bank
// account, JWT token and login-attempt repositories on PostgreSQL (ADR 0015, stage 3.5).
type Repos = typeof import("@/server/repositories/config.repository") &
	typeof import("@/server/repositories/data-plan.repository") &
	typeof import("@/server/repositories/faq.repository") &
	typeof import("@/server/repositories/contact.repository") &
	typeof import("@/server/repositories/api-key.repository") &
	typeof import("@/server/repositories/activity.repository") &
	typeof import("@/server/repositories/idempotency.repository") &
	typeof import("@/server/repositories/setup-lock.repository") &
	typeof import("@/server/repositories/card.repository") &
	typeof import("@/server/repositories/manual-account.repository") &
	typeof import("@/server/repositories/jwt-token.repository") &
	typeof import("@/server/repositories/login-attempt.repository");
let r: Repos;
let disconnectPrisma: () => Promise<void>;
let n = 0;
const person = async () =>
	(await insertUser({ bvn: `3333333333${++n}`.slice(0, 11) })).id;

beforeAll(async () => {
	r = Object.assign(
		{},
		await import("@/server/repositories/config.repository"),
		await import("@/server/repositories/data-plan.repository"),
		await import("@/server/repositories/faq.repository"),
		await import("@/server/repositories/contact.repository"),
		await import("@/server/repositories/api-key.repository"),
		await import("@/server/repositories/activity.repository"),
		await import("@/server/repositories/idempotency.repository"),
		await import("@/server/repositories/setup-lock.repository"),
		await import("@/server/repositories/card.repository"),
		await import("@/server/repositories/manual-account.repository"),
		await import("@/server/repositories/jwt-token.repository"),
		await import("@/server/repositories/login-attempt.repository")
	) as Repos;
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
});
afterAll(async () => {
	await disconnectPrisma();
});
beforeEach(resetDatabase);

describe("settings and use case", () => {
	it("the use case is made with the database's defaults when there is none, once read it is the same one", async () => {
		expect(await r.configRepository.useCase()).toBeNull();
		const made = await r.configRepository.useCaseOrCreate();
		expect(made).toMatchObject({
			registration: "enable",
			airtimeMini: 100,
			airtimeMax: 5000,
			referralBonusLimit: 1,
		});
		expect(String(made._id)).toMatch(/^[0-9a-f]{24}$/);
		expect(String((await r.configRepository.useCaseOrCreate())._id)).toBe(
			String(made._id)
		);
		expect(await r.configRepository.useCases()).toHaveLength(1);
	});

	it("a write casts numbers (text or number), keeps percentages' four places and refuses what is not a number", async () => {
		const set = await r.configRepository.createSettings({
			mtnCommission: "2.25",
			minimumDeposit: "3000",
		});
		expect(set).toMatchObject({ mtnCommission: 2.25, minimumDeposit: 3000 });
		const after = await r.configRepository.updateSettings(set._id, {
			gloCommission: 0.1235,
			cablesCommission: undefined, // not said: not changed
		});
		expect(after).toMatchObject({
			gloCommission: 0.1235,
			cablesCommission: 0.5,
		});
		await expect(
			r.configRepository.updateSettings(set._id, { mtnCommission: "abc" })
		).rejects.toThrow("finite number");
		await expect(
			r.configRepository.updateUseCase(
				(await r.configRepository.useCaseOrCreate())._id,
				{ referralBonusLimit: 1.5 }
			)
		).rejects.toThrow("whole number");
	});

	it("a field the model does not have is dropped, as the strict schema dropped it", async () => {
		const made = await r.configRepository.createUseCase({
			airtime: "disable",
			notAField: "x",
		});
		expect(made.airtime).toBe("disable");
		expect(made.notAField).toBeUndefined();
		expect((await r.configRepository.findUseCase(made._id)).airtime).toBe(
			"disable"
		);
		expect(await r.configRepository.findUseCase("nope")).toBeNull();
	});
});

describe("data plans", () => {
	it("prices are text in the API and numbers in the table; a price not set is the empty text", async () => {
		const plan = await r.dataPlanRepository.create({
			network: "MTN",
			planId: 1,
			price: "300",
			reseller_price: "280",
		});
		expect(plan).toMatchObject({
			planId: "1",
			price: "300",
			reseller_price: "280",
			topuser_price: "",
			enabler: "enable",
		});
		const row = await db.dataPlan.findUniqueOrThrow({
			where: { id: String(plan._id) },
		});
		expect(Number(row.price)).toBe(300);
		expect(row.topuser_price).toBeNull();
		const updated = await r.dataPlanRepository.update(plan._id, {
			reseller_price: "",
			price: 310.5,
		});
		expect(updated).toMatchObject({ price: "310.5", reseller_price: "" });
	});

	it("is found by network and plan, listed newest first, and the plans for everyone only the enabled ones", async () => {
		const a = await r.dataPlanRepository.create({
			network: "MTN",
			planId: "1",
			price: 100,
		});
		const b = await r.dataPlanRepository.create({
			network: "GLO",
			planId: "2",
			price: 200,
			enabler: "disable",
		});
		expect(
			String((await r.dataPlanRepository.findByNetworkAndPlan("MTN", 1))._id)
		).toBe(String(a._id));
		expect(
			(await r.dataPlanRepository.listFor(true)).map(p => String(p._id))
		).toEqual([String(b._id), String(a._id)]);
		expect(
			(await r.dataPlanRepository.listFor(false)).map(p => String(p._id))
		).toEqual([String(a._id)]);
		expect(await r.dataPlanRepository.remove(a._id)).toMatchObject({
			network: "MTN",
		});
		expect(await r.dataPlanRepository.findById(a._id)).toBeNull();
	});
});

describe("faq, contact messages and manual accounts", () => {
	it("a built FAQ entry has its id before it is saved, so a failure after the save can remove it", async () => {
		const entry = r.faqRepository.build({ summary: " Q ", details: "A" });
		expect(String(entry._id)).toMatch(/^[0-9a-f]{24}$/);
		await r.faqRepository.save(entry);
		expect((await r.faqRepository.findById(entry._id)).summary).toBe("Q");
		expect(
			await r.faqRepository.update(entry._id, { details: "B" })
		).toMatchObject({ details: "B" });
		expect(await r.faqRepository.remove(entry._id)).toMatchObject({
			summary: "Q",
		});
		expect(await r.faqRepository.list()).toEqual([]);
	});

	it("contact messages are listed newest first, a page at a time, with the total", async () => {
		for (const name of ["Ada", "Bola", "Chi"]) {
			await r.contactRepository.create({
				fullname: name,
				email: `${name}@x.test`,
				message: `hi from ${name}`,
			});
			await new Promise(done => setTimeout(done, 5));
		}
		const page = await r.contactRepository.page({ page: "1", limit: "2" });
		expect(page.total).toBe(3);
		expect(page.data.map(m => m.fullname)).toEqual(["Chi", "Bola"]);
		const slug = (await db.contact.findFirstOrThrow()).slug;
		expect(slug).toMatch(/^ada-[0-9a-f]{7}$/);
	});

	it("a manual account is found by bank and number, listed oldest first, and removed", async () => {
		const made = await r.manualAccountRepository.create({
			account_number: " 0123456789 ",
			account_name: "Ada",
			bank_name: "Bank",
			bank_code: "044",
		});
		expect(made.account_number).toBe("0123456789");
		expect(
			String(
				(await r.manualAccountRepository.findByAccount("044", "0123456789"))._id
			)
		).toBe(String(made._id));
		expect(
			await r.manualAccountRepository.findByAccount("044", "1")
		).toBeNull();
		expect(await r.manualAccountRepository.list()).toHaveLength(1);
		await r.manualAccountRepository.remove(made._id);
		expect(await r.manualAccountRepository.findById(made._id)).toBeNull();
	});
});

describe("keys, sessions, logins and the activity record", () => {
	it("a reseller's keys: one record, found by either key, shown without anything else, replaced as it was answered", async () => {
		const user = await person();
		const made = await r.apiKeyRepository.create({
			user,
			test_key: "sk_test_a",
			live_key: "sk_live_a",
		});
		expect(
			await r.apiKeyRepository.findByKey("live", "sk_live_a")
		).toMatchObject({ user });
		expect(await r.apiKeyRepository.findByKey("test", "sk_live_a")).toBeNull();
		expect(await r.apiKeyRepository.isTaken("test_key", "sk_test_a")).toBe(
			true
		);
		expect(await r.apiKeyRepository.isTaken("live_key", "nope")).toBe(false);
		const before = await r.apiKeyRepository.setKeys(made._id, {
			test_key: "sk_test_b",
			live_key: "sk_live_b",
		});
		expect(before.live_key).toBe("sk_live_a"); // as it was
		await r.apiKeyRepository.setWebhook(made._id, "https://h.example.test");
		const shown = await r.apiKeyRepository.showFor(user);
		expect({ ...shown }).toEqual({
			_id: made._id,
			live_key: "sk_live_b",
			test_key: "sk_test_b",
			webhook: "https://h.example.test",
		});
		await expect(
			r.apiKeyRepository.create({ user, test_key: "x", live_key: "y" })
		).rejects.toMatchObject({ code: "P2002" }); // one record a person
	});

	it("a person's session on a channel is one row: a newer login replaces its token", async () => {
		const user = await person();
		// with no session at all there is nothing that could have been replaced
		expect(await r.jwtTokenRepository.isCurrent(user, "anything")).toBe(true);
		await r.jwtTokenRepository.saveForChannel(user, "auth", "one");
		await r.jwtTokenRepository.saveForChannel(user, "auth", "two");
		await r.jwtTokenRepository.saveForChannel(user, "api", "three");
		expect(await db.jwtToken.count()).toBe(2);
		expect(await r.jwtTokenRepository.isCurrent(user, "two")).toBe(true);
		expect(await r.jwtTokenRepository.isCurrent(user, "three")).toBe(true);
		expect(await r.jwtTokenRepository.isCurrent(user, "one")).toBe(false);
		expect(await r.jwtTokenRepository.isCurrent("not-an-id", "two")).toBe(
			false
		);
	});

	it("sign-in attempts are numbered one by one, suspended, reactivated and forgotten", async () => {
		const user = await person();
		// made at the same moment, and still each gets a number of its own
		const turns = await Promise.all(
			[...Array(8).keys()].map(() => r.loginAttemptRepository.takeAttempt(user))
		);
		expect(turns.map(t => t.attempt).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(new Set(turns.map(t => t._id)).size).toBe(1);
		const id = turns[0]._id;
		const until = new Date(Date.now() + 60_000);
		expect(await r.loginAttemptRepository.suspend(id, until)).toMatchObject({
			status: false,
			statusText: "suspended",
		});
		expect(await r.loginAttemptRepository.reactivate(id, 2)).toMatchObject({
			attempt: 0,
			status: true,
			statusText: "active",
			no_of_suspension: 3,
		});
		// a second request that saw it expire changes nothing, so nothing counted since is wiped
		await r.loginAttemptRepository.takeAttempt(user);
		expect(await r.loginAttemptRepository.reactivate(id, 3)).toMatchObject({
			attempt: 1,
			no_of_suspension: 3,
		});
		expect((await r.loginAttemptRepository.clearAttempts(user)).attempt).toBe(
			0
		);
		await r.loginAttemptRepository.removeForUser(user);
		expect(await r.loginAttemptRepository.findByUser(user)).toBeNull();
	});

	it("a saved card's security code is never in its JSON, and only its owner finds it", async () => {
		const owner = await person();
		const card = await db.card.create({
			data: {
				id: newId(),
				userId: owner,
				card_number: "5399",
				card_expiry: "12/30",
				card_cvv: "123",
			},
		});
		const found = await r.cardRepository.findOwned(owner, card.id);
		expect(found.card_cvv).toBe("123"); // the code itself is for the code that pays
		expect(JSON.parse(JSON.stringify(found)).card_cvv).toBeUndefined();
		expect(
			await r.cardRepository.findOwned(await person(), card.id)
		).toBeNull();
		expect(await r.cardRepository.findByUser(owner)).toHaveLength(1);
		await r.cardRepository.remove(card.id);
		expect(await r.cardRepository.findByUser(owner)).toEqual([]);
	});

	it("an activity is one row, written once, with the person and what it was about", async () => {
		const user = await person();
		const made = await r.activityRepository.record({
			user,
			message: "Successful Login",
			reference: user,
			IdPath: "User",
			deviceProperties: { browser: "x" },
			isAdmin: undefined,
		});
		expect(made).toMatchObject({
			message: "Successful Login",
			IdPath: "User",
			isAdmin: true,
			deviceProperties: { browser: "x" },
		});
		await expect(r.activityRepository.record({ user })).rejects.toThrow(
			"message"
		);
	});
});

describe("the first-run lock and idempotency keys", () => {
	it("of two callers at the same moment, only one takes the lock; releasing lets the next take it", async () => {
		const results = await Promise.all([
			r.setupLockRepository.claim("first-agent"),
			r.setupLockRepository.claim("first-agent"),
			r.setupLockRepository.claim("first-agent"),
		]);
		expect(results.filter(Boolean)).toHaveLength(1);
		await r.setupLockRepository.release("first-agent");
		expect(await r.setupLockRepository.claim("first-agent")).toBe(true);
	});

	it("a request is begun once however many arrive at the same moment, and its answer is kept", async () => {
		const user = await person();
		const input = {
			user,
			key: "key-12345678",
			scope: "POST:/x",
			requestHash: "h",
		};
		const begun = await Promise.all(
			Array.from({ length: 5 }, () => r.idempotencyRepository.begin(input))
		);
		expect(begun.filter(b => b.isNew)).toHaveLength(1);
		expect(new Set(begun.map(b => String(b.record._id))).size).toBe(1);
		const id = begun[0].record._id;
		await r.idempotencyRepository.finish(id, {
			status: "completed",
			responseStatus: 201,
			responseBody: { msg: "made" },
		});
		const again = await r.idempotencyRepository.begin(input);
		expect(again.isNew).toBe(false);
		expect(again.record).toMatchObject({
			status: "completed",
			responseStatus: 201,
			responseBody: { msg: "made" },
		});
	});

	it("a key older than two days is forgotten, as MongoDB's time-to-live index forgot it", async () => {
		const user = await person();
		const input = {
			user,
			key: "key-87654321",
			scope: "POST:/x",
			requestHash: "h",
		};
		const first = await r.idempotencyRepository.begin(input);
		await db.idempotencyKey.update({
			where: { id: String(first.record._id) },
			data: { expiresAt: new Date(Date.now() - 1000) },
		});
		const second = await r.idempotencyRepository.begin(input);
		expect(second.isNew).toBe(true);
		expect(String(second.record._id)).not.toBe(String(first.record._id));
	});
});
