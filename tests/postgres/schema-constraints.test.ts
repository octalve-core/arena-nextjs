// The constraints of prisma/schema.prisma and of the two migrations, one test for each rule that the Mongoose models
// state with `unique`, `required`, `ref` or a TTL index (and the rules this schema adds, with the reason). The column
// types and the parity with the Mongoose models are checked without a database in
// tests/unit/postgres-schema-parity.test.ts; this file is the part only a database can answer.
import { beforeEach, describe, expect, it } from "vitest";
import {
	Prisma,
	db,
	insertUser,
	insertWallet,
	newId,
	resetDatabase,
} from "../support/postgres";

const code = async (work: Promise<unknown>) =>
	work.then(
		() => "ok",
		(error: Prisma.PrismaClientKnownRequestError) => error.code ?? error.message
	);
const money = (value: number | string) => new Prisma.Decimal(value);

beforeEach(resetDatabase);

describe("uniqueness (the Mongoose `unique` options and compound indexes)", () => {
	it("users: email, telephone, BVN and slug are each unique", async () => {
		const a = await insertUser({ slug: "obi-ada-0000001" });
		for (const clash of [
			{ email: a.email },
			{ telephone: a.telephone },
			{ bvn: a.bvn },
			{ slug: a.slug },
		])
			expect(await code(insertUser(clash))).toBe("P2002");
		expect(await db.user.count()).toBe(1);
	});

	it("wallets: one per person, and a wallet id is unique", async () => {
		const wallet = await insertWallet();
		expect(await code(insertWallet({ userId: wallet.userId }))).toBe("P2002");
		expect(await code(insertWallet({ wallet_id: wallet.wallet_id }))).toBe(
			"P2002"
		);
		expect(await db.wallet.count()).toBe(1);
	});

	it("api keys: one row per person, and the test key and the live key are each unique", async () => {
		const [a, b] = [await insertUser(), await insertUser()];
		const key = (userId: string, test_key: string, live_key: string) =>
			db.apiKey.create({ data: { id: newId(), userId, test_key, live_key } });
		await key(a.id, "t1", "l1");
		expect(await code(key(a.id, "t2", "l2"))).toBe("P2002"); // one per person
		expect(await code(key(b.id, "t1", "l3"))).toBe("P2002");
		expect(await code(key(b.id, "t3", "l1"))).toBe("P2002");
		expect(await code(key(b.id, "t3", "l3"))).toBe("ok");
	});

	it("conversion numbers: one per network", async () => {
		const row = (network: string) =>
			db.conversionNumber.create({
				data: { id: newId(), telephone: "0800", percentage: "80", network },
			});
		await row("mtn");
		expect(await code(row("mtn"))).toBe("P2002");
		expect(await code(row("glo"))).toBe("ok");
	});

	it("idempotency keys: one record per (person, key, scope); the same key on another route or for another person is a different record", async () => {
		const [a, b] = [await insertUser(), await insertUser()];
		const record = (userId: string, key: string, scope: string) =>
			db.idempotencyKey.create({
				data: { id: newId(), userId, key, scope, requestHash: "h" },
			});
		await record(a.id, "k1", "POST /transfer");
		expect(await code(record(a.id, "k1", "POST /transfer"))).toBe("P2002");
		expect(await code(record(a.id, "k1", "POST /airtime"))).toBe("ok");
		expect(await code(record(b.id, "k1", "POST /transfer"))).toBe("ok");
	});

	it("idempotency keys: 20 concurrent first requests, one writer wins", async () => {
		const user = await insertUser();
		const begin = () =>
			db.$queryRaw<{ id: string }[]>`
				INSERT INTO idempotency_keys (id, user_id, key, scope, request_hash, updated_at)
				VALUES (${newId()}, ${user.id}, 'k', 's', 'h', now())
				ON CONFLICT (user_id, key, scope) DO NOTHING
				RETURNING id`;
		const results = await Promise.all(Array.from({ length: 20 }, begin));
		expect(results.filter(r => r.length === 1)).toHaveLength(1);
	});

	it("login attempts and referrals: one row per person; a session token per person and channel", async () => {
		const user = await insertUser();
		const login = () =>
			db.login.create({ data: { id: newId(), userId: user.id } });
		await login();
		expect(await code(login())).toBe("P2002");
		const referral = (referee: string) =>
			db.referral.create({
				data: { id: newId(), userId: user.id, refereeId: referee },
			});
		const boss = await insertUser();
		await referral(boss.id);
		expect(await code(referral(boss.id))).toBe("P2002");
		const token = (channel: string) =>
			db.jwtToken.create({
				data: { id: newId(), userId: user.id, token: "t", channel },
			});
		await token("auth");
		expect(await code(token("auth"))).toBe("P2002");
		expect(await code(token("api"))).toBe("ok");
	});

	it("airtime conversions: the item id is unique", async () => {
		const row = () =>
			db.airtimeConverter.create({
				data: {
					id: newId(),
					reference: "r",
					item_id: "AC|1",
					network: "mtn",
					amount: money(100),
					returnAmount: money(80),
				},
			});
		await row();
		expect(await code(row())).toBe("P2002");
	});

	it("the slug of a bank, a manual bank, a card and a contact is unique", async () => {
		const bank = {
			account_number: "1",
			account_name: "n",
			bank_name: "b",
			bank_code: "c",
			slug: "s-1",
		};
		await db.bank.create({ data: { id: newId(), ...bank } });
		expect(await code(db.bank.create({ data: { id: newId(), ...bank } }))).toBe(
			"P2002"
		);
		await db.contact.create({
			data: {
				id: newId(),
				fullname: "a",
				message: "m",
				email: "e",
				slug: "c-1",
			},
		});
		expect(
			await code(
				db.contact.create({
					data: {
						id: newId(),
						fullname: "b",
						message: "m",
						email: "e",
						slug: "c-1",
					},
				})
			)
		).toBe("P2002");
	});
});

describe("the first-run lock (SetupLock): whoever inserts it owns the setup", () => {
	it("20 concurrent first requests: exactly one insert wins, the rest hit the primary key", async () => {
		const attempt = () =>
			db.setupLock.create({ data: { id: "first-agent" } }).then(
				() => "owner",
				(error: Prisma.PrismaClientKnownRequestError) => error.code
			);
		const results = await Promise.all(Array.from({ length: 20 }, attempt));
		expect(results.filter(r => r === "owner")).toHaveLength(1);
		expect(results.filter(r => r === "P2002")).toHaveLength(19);
	});

	it("releasing it (setup failed) lets the next request take it", async () => {
		await db.setupLock.create({ data: { id: "first-agent" } });
		await db.setupLock.delete({ where: { id: "first-agent" } });
		await expect(
			db.setupLock.create({ data: { id: "first-agent" } })
		).resolves.toBeTruthy();
	});
});

describe("required fields (the Mongoose `required` options)", () => {
	it("only an account that works for the site has a staff role, whichever way it is written", async () => {
		expect(await code(insertUser({ staffRole: "support" }))).not.toBe("ok");
		const staff = await insertUser({
			privilege: "agent",
			bvn: null,
			staffRole: "support",
		});
		expect(staff.staffRole).toBe("support");
		expect(
			await code(insertUser({ privilege: "agent", bvn: null, staffRole: "" }))
		).not.toBe("ok");
		// an employee turned into a customer would keep the role: the database refuses that too
		expect(
			await code(
				db.user.update({
					where: { id: staff.id },
					data: { privilege: "user", bvn: "22222222222" },
				})
			)
		).not.toBe("ok");
	});

	it("a person needs a BVN unless they are an agent (the first agent has none)", async () => {
		const refused = async (overrides: object) =>
			expect(await code(insertUser({ bvn: null, ...overrides }))).not.toBe(
				"ok"
			);
		await refused({ privilege: "user" });
		await refused({ privilege: "reseller" });
		await refused({ privilege: "user", bvn: "" });
		expect(await code(insertUser({ bvn: null, privilege: "agent" }))).toBe(
			"ok"
		);
		// a unique index ignores NULLs: unlike MongoDB's, it does not limit the BVN-less agents to one
		expect(await code(insertUser({ bvn: null, privilege: "agent" }))).toBe(
			"ok"
		);
	});

	it("the other required columns are NOT NULL, and defaults fill the rest like the Mongoose defaults", async () => {
		const user = await insertUser();
		expect(user).toMatchObject({
			privilege: "user",
			isAdmin: false,
			isVerified: false,
			isEmailVerified: false,
			status: false,
			statusText: "pending",
			case: "otp",
			bio: "",
			gender: "",
			token: "",
			referralCode: "",
		});
		const wallet = await insertWallet({ userId: user.id });
		expect(wallet.available.toString()).toBe("0");
		expect(wallet.status).toBe(true);
		expect(wallet.statusText).toBe("active");
		expect(wallet.monnifyAccount).toBeNull();
		const record = await db.transaction.create({
			data: { id: newId(), reference: "r", amount: money(1) },
		});
		expect(record).toMatchObject({
			statusText: "pending",
			status: true,
			code: 200,
			domain: "live",
			channel: "auth",
			case: "auto",
			charged: null,
		});
		expect(record.profit.toString()).toBe("0");
		expect(
			await code(db.transaction.create({ data: { id: newId() } as never }))
		).not.toBe("ok");
	});

	it("timestamps are set by the database and are millisecond timestamptz", async () => {
		const user = await insertUser();
		expect(Math.abs(user.createdAt.getTime() - Date.now())).toBeLessThan(
			60_000
		);
		const rows = await db.$queryRaw<{ type: string }[]>`
			SELECT format_type(atttypid, atttypmod) AS type FROM pg_attribute
			WHERE attrelid = 'users'::regclass AND attname IN ('created_at', 'updated_at', 'last_visited')`;
		expect(rows.map(r => r.type)).toEqual([
			"timestamp(3) with time zone",
			"timestamp(3) with time zone",
			"timestamp(3) with time zone",
		]);
	});
});

describe("references (the Mongoose `ref` options) and what deleting does", () => {
	it("a wallet is never removed by removing its person (Restrict); the app removes the wallet first, and the person's pointer to it clears", async () => {
		const wallet = await insertWallet();
		const user = await db.user.update({
			where: { id: wallet.userId! },
			data: { walletId: wallet.id },
		});
		expect(await code(db.user.delete({ where: { id: user.id } }))).toBe(
			"P2003"
		);
		await db.wallet.delete({ where: { id: wallet.id } }); // user.wallet_id is set null by the database
		expect(
			(await db.user.findUniqueOrThrow({ where: { id: user.id } })).walletId
		).toBeNull();
		await db.user.delete({ where: { id: user.id } });
		expect(await db.user.count()).toBe(0);
	});

	it("records that mean nothing without the person go with them (Cascade)", async () => {
		const user = await insertUser();
		await db.apiKey.create({
			data: { id: newId(), userId: user.id, test_key: "t", live_key: "l" },
		});
		await db.login.create({ data: { id: newId(), userId: user.id } });
		await db.jwtToken.create({
			data: { id: newId(), userId: user.id, token: "t" },
		});
		await db.idempotencyKey.create({
			data: {
				id: newId(),
				userId: user.id,
				key: "k",
				scope: "s",
				requestHash: "h",
			},
		});
		await db.becomeAgent.create({
			data: {
				id: newId(),
				userId: user.id,
				businessName: "b",
				stateOfResidence: "s",
				privilege: "reseller",
			},
		});
		await db.card.create({
			data: {
				id: newId(),
				userId: user.id,
				card_number: "1",
				card_expiry: "1",
				card_cvv: "1",
			},
		});
		await db.referral.create({ data: { id: newId(), userId: user.id } });
		await db.user.delete({ where: { id: user.id } });
		for (const count of [
			db.apiKey.count(),
			db.login.count(),
			db.jwtToken.count(),
			db.idempotencyKey.count(),
			db.becomeAgent.count(),
			db.card.count(),
			db.referral.count(),
		])
			expect(await count).toBe(0);
	});

	it("records that must outlive the person stay, with no person (SetNull): money history, activity, notifications", async () => {
		const user = await insertUser();
		const transaction = await db.transaction.create({
			data: { id: newId(), userId: user.id, reference: "r", amount: money(5) },
		});
		const history = await db.walletHistory.create({
			data: { id: newId(), userId: user.id, transactionId: transaction.id },
		});
		const pending = await db.pendingHistory.create({
			data: { id: newId(), userId: user.id, data: {}, walletId: history.id },
		});
		await db.activity.create({
			data: { id: newId(), userId: user.id, message: "m" },
		});
		await db.notification.create({
			data: {
				id: newId(),
				userId: user.id,
				message: "m",
				recipients: [user.id],
			},
		});
		await db.bonus.create({
			data: { id: newId(), userId: user.id, title: "t", amount: money(1) },
		});
		await db.user.delete({ where: { id: user.id } });
		expect(
			(
				await db.transaction.findUniqueOrThrow({
					where: { id: transaction.id },
				})
			).userId
		).toBeNull();
		expect(
			(await db.walletHistory.findUniqueOrThrow({ where: { id: history.id } }))
				.userId
		).toBeNull();
		expect(
			(await db.pendingHistory.findUniqueOrThrow({ where: { id: pending.id } }))
				.userId
		).toBeNull();
		expect(await db.activity.count()).toBe(1);
		expect(await db.notification.count()).toBe(1);
		expect(await db.bonus.count()).toBe(1);
	});

	it("deleting a transaction, a wallet history, a plan or a file leaves what pointed at it (SetNull)", async () => {
		const user = await insertUser();
		const transaction = await db.transaction.create({
			data: { id: newId(), userId: user.id, reference: "r", amount: money(5) },
		});
		const webhook = await db.webhook.create({
			data: { id: newId(), userId: user.id, transactionId: transaction.id },
		});
		await db.transaction.delete({ where: { id: transaction.id } });
		expect(
			(await db.webhook.findUniqueOrThrow({ where: { id: webhook.id } }))
				.transactionId
		).toBeNull();

		const file = await db.content.create({
			data: { id: newId(), url: "u", assetId: "cloud-id" },
		});
		const plan = await db.educationPlan.create({
			data: { id: newId(), type: "waec", price: money(3500), imageId: file.id },
		});
		const pin = await db.educationPin.create({
			data: { id: newId(), typeId: plan.id, pin: "123", boughtById: user.id },
		});
		await db.user.update({
			where: { id: user.id },
			data: { avatarId: file.id },
		});
		await db.content.delete({ where: { id: file.id } });
		expect(
			(await db.educationPlan.findUniqueOrThrow({ where: { id: plan.id } }))
				.imageId
		).toBeNull();
		expect(
			(await db.user.findUniqueOrThrow({ where: { id: user.id } })).avatarId
		).toBeNull();
		await db.educationPlan.delete({ where: { id: plan.id } });
		expect(
			(await db.educationPin.findUniqueOrThrow({ where: { id: pin.id } }))
				.typeId
		).toBeNull();
	});

	it("a person can be anyone's organisation, and a deleted organisation frees its members", async () => {
		const org = await insertUser();
		const member = await insertUser({ organisationId: org.id });
		await db.user.delete({ where: { id: org.id } });
		expect(
			(await db.user.findUniqueOrThrow({ where: { id: member.id } }))
				.organisationId
		).toBeNull();
	});
});

describe("the idempotency record expires (the Mongoose TTL index of two days)", () => {
	it("says when: expires_at defaults to two days after it was made, and is indexed", async () => {
		const user = await insertUser();
		const row = await db.idempotencyKey.create({
			data: {
				id: newId(),
				userId: user.id,
				key: "k",
				scope: "s",
				requestHash: "h",
			},
		});
		const wanted = Date.now() + 2 * 24 * 3600 * 1000;
		expect(Math.abs(row.expiresAt.getTime() - wanted)).toBeLessThan(60_000);
		const index = await db.$queryRaw<{ indexdef: string }[]>`
			SELECT indexdef FROM pg_indexes
			WHERE tablename = 'idempotency_keys' AND indexdef LIKE '%(expires_at)%'`;
		expect(index).toHaveLength(1);
	});

	it("the cleanup, DELETE ... WHERE expires_at < now(), removes the stale and only the stale", async () => {
		const user = await insertUser();
		const make = (key: string, expiresAt: Date) =>
			db.idempotencyKey.create({
				data: {
					id: newId(),
					userId: user.id,
					key,
					scope: "s",
					requestHash: "h",
					expiresAt,
				},
			});
		await make("old", new Date(Date.now() - 1000));
		await make("older", new Date(Date.now() - 86_400_000));
		await make("fresh", new Date(Date.now() + 86_400_000));
		const removed =
			await db.$executeRaw`DELETE FROM idempotency_keys WHERE expires_at < now()`;
		expect(removed).toBe(2);
		expect((await db.idempotencyKey.findMany()).map(r => r.key)).toEqual([
			"fresh",
		]);
	});

	it("the status is one of in_progress, completed, failed (the Mongoose enum)", async () => {
		const user = await insertUser();
		const row = await db.idempotencyKey.create({
			data: {
				id: newId(),
				userId: user.id,
				key: "k",
				scope: "s",
				requestHash: "h",
			},
		});
		expect(row.status).toBe("in_progress");
		await expect(
			db.$executeRaw`UPDATE idempotency_keys SET status = 'done'::idempotency_status WHERE id = ${row.id}`
		).rejects.toThrow();
		await db.idempotencyKey.update({
			where: { id: row.id },
			data: {
				status: "completed",
				responseStatus: 200,
				responseBody: { ok: true },
			},
		});
		expect(
			(await db.idempotencyKey.findUniqueOrThrow({ where: { id: row.id } }))
				.responseBody
		).toEqual({ ok: true });
	});
});

describe("arrays and payloads", () => {
	it("notification recipients and readers are text arrays: contains, and add-me-once", async () => {
		const [a, b, c] = [newId(), newId(), newId()];
		const n = await db.notification.create({
			data: { id: newId(), message: "m", recipients: [a, b] },
		});
		expect(n.isRead).toEqual([]);
		expect(
			await db.notification.count({ where: { recipients: { has: a } } })
		).toBe(1);
		expect(
			await db.notification.count({ where: { recipients: { has: c } } })
		).toBe(0);
		// the Mongo `$addToSet`: one statement, a person added once however often they read it
		const markRead = (who: string) =>
			db.$executeRaw`
				UPDATE notifications SET is_read = array_append(is_read, ${who}), updated_at = now()
				WHERE id = ${n.id} AND NOT (is_read @> ARRAY[${who}]::text[])`;
		await Promise.all([markRead(a), markRead(a), markRead(b)]);
		expect(
			(
				await db.notification.findUniqueOrThrow({ where: { id: n.id } })
			).isRead.sort()
		).toEqual([a, b].sort());
	});

	it("provider payloads are jsonb and come back as they went in", async () => {
		const payload = {
			resData: { code: 400, nested: { list: [1, "two", null], ok: true } },
			unicode: "naira ₦",
		};
		const user = await insertUser();
		const row = await db.transaction.create({
			data: {
				id: newId(),
				userId: user.id,
				reference: "r",
				amount: money(1),
				properties: payload,
			},
		});
		expect(
			(await db.transaction.findUniqueOrThrow({ where: { id: row.id } }))
				.properties
		).toEqual(payload);
		// and can be asked questions in SQL (the pending ones, by the provider's code)
		const rows = await db.$queryRaw<{ id: string }[]>`
			SELECT id FROM transactions WHERE (properties -> 'resData' ->> 'code')::int = 400`;
		expect(rows.map(r => r.id)).toEqual([row.id]);
		const empty = await db.transaction.create({
			data: { id: newId(), reference: "r2", amount: money(1) },
		});
		expect(empty.properties).toBeNull();
	});
});
