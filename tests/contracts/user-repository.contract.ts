// What the user repository must do on whichever database answers (ADR 0015, rule 2). Run by
// tests/integration/user-repository.test.ts (MongoDB) and tests/postgres/user-repository.test.ts (PostgreSQL).
// A user record holds the password hash, the one-time code and the BVN: most of what is checked here is what a
// response is made of (the JSON), and which fields a query returns at all.
import { describe, expect, it } from "vitest";
import type { UserRepository } from "@/server/repositories/user.repository";

export interface UserWorld {
	repo: UserRepository;
	/** A wallet row for that person (its PIN hash is `$2a$pin`). */
	newWallet(user: string, walletId: string): Promise<string>;
	/** A stored picture. */
	newContent(user: string): Promise<string>;
	backdate(id: unknown, createdAt: Date): Promise<void>;
	countUsers(): Promise<number>;
	countWallets(): Promise<number>;
}

const text = (value: unknown) => String(value);
const json = (value: unknown) => JSON.parse(JSON.stringify(value));
const keys = (value: unknown) => Object.keys(json(value)).sort();
const SECRET =
	/\$2a\$secret|CODE-123|22222222222|\$2a\$pin|"password"|"token"|"bvn"/;

export function userRepositoryContract(world: () => UserWorld) {
	const w = () => world();
	const repo = () => w().repo;
	let n = 0;
	const make = async (overrides: Record<string, any> = {}) => {
		n += 1;
		return repo().create({
			firstName: "Ada",
			lastName: "Obi",
			email: `ada${n}@example.test`,
			telephone: `0803${String(n).padStart(7, "0")}`,
			bvn: `22222222222${n}`,
			password: "$2a$secret",
			token: "CODE-123",
			referralCode: `REF${n}`,
			...overrides,
		});
	};
	const id = async (overrides: Record<string, any> = {}) =>
		text((await make(overrides))._id);

	describe("create", () => {
		it("keeps what it is given, trims what the model trims, and defaults the rest", async () => {
			const made = await make({
				firstName: "  Ada  ",
				lastName: " Obi ",
				email: " Ada@Example.test ",
				telephone: " 08030000001 ",
				bio: "  hello  ",
			});
			const found = await repo().findById(made._id);
			expect(found).toMatchObject({
				firstName: "Ada",
				lastName: "Obi",
				email: "Ada@Example.test",
				telephone: "08030000001",
				bio: "hello",
				privilege: "user",
				gender: "",
				isAdmin: false,
				isVerified: false,
				isEmailVerified: false,
				isToReset: false,
				status: false,
				statusText: "pending",
				case: "otp",
				password: "$2a$secret",
				token: "CODE-123",
			});
			expect(found.lastVisited).toBeInstanceOf(Date);
			expect(found.createdAt).toBeInstanceOf(Date);
		});

		it("refuses a person without a name, e-mail, telephone or password, and a duplicate of any of them", async () => {
			for (const missing of [
				"firstName",
				"lastName",
				"email",
				"telephone",
				"password",
			])
				await expect(make({ [missing]: undefined })).rejects.toBeTruthy();
			const first = await make({
				email: "same@example.test",
				telephone: "0801",
				bvn: "111",
			});
			await expect(make({ email: "same@example.test" })).rejects.toBeTruthy();
			await expect(make({ telephone: "0801" })).rejects.toBeTruthy();
			await expect(make({ bvn: "111" })).rejects.toBeTruthy();
			expect(await w().countUsers()).toBe(1);
			expect(text(first._id)).toMatch(/^[0-9a-f]{24}$/);
		});

		it("there is no agent until there is one", async () => {
			expect(await repo().hasAgent()).toBe(false);
			await make();
			expect(await repo().hasAgent()).toBe(false);
			await make({ bvn: undefined, privilege: "agent" });
			expect(await repo().hasAgent()).toBe(true);
		});

		it("needs a BVN, except for an agent (the first agent has none)", async () => {
			await expect(make({ bvn: undefined })).rejects.toBeTruthy();
			const agent = await make({ bvn: undefined, privilege: "agent" });
			expect(agent.privilege).toBe("agent");
			expect(await repo().hasAgent()).toBe(true);
		});

		it("refuses a text field that is an object, as a Mongoose cast does", async () => {
			await expect(make({ firstName: { $ne: "" } })).rejects.toBeTruthy();
			await expect(make({ email: ["a@b.test"] })).rejects.toBeTruthy();
		});

		it("makes a slug from the name, a counter when another person has it, and a new one on a rename", async () => {
			const a = await make();
			const b = await make();
			const c = await make({ firstName: "Émeka", lastName: "Ünal" });
			expect(a.slug).toBe("obi-ada");
			expect(b.slug).toBe("obi-ada-0000001");
			expect(c.slug).toMatch(/^(uenal|unal)-(emeka)$/);
			await repo().updateProfile(b._id, { firstName: "ADA" }); // a new spelling of the same slug: it keeps its own
			expect((await repo().findById(b._id)).slug).toBe("obi-ada-0000001");
			await repo().updateProfile(a._id, { firstName: "Zed" });
			expect((await repo().findById(a._id)).slug).toBe("obi-zed");
			await repo().updateProfile(a._id, { bio: "no new name" });
			expect((await repo().findById(a._id)).slug).toBe("obi-zed");
		});
	});

	describe("the secrets never leave in a response", () => {
		it("the record has them (the code that checks a password reads them), its JSON does not", async () => {
			const made = await make();
			const found = await repo().findById(made._id);
			expect(found.password).toBe("$2a$secret");
			expect(found.token).toBe("CODE-123");
			expect(found.bvn).toMatch(/^22222222222/);
			expect(JSON.stringify(found)).not.toMatch(SECRET);
			expect(keys(found)).not.toEqual(expect.arrayContaining(["password"]));
			for (const fn of [
				() => repo().findByEmail(found.email),
				() => repo().findByTelephone(found.telephone),
				() => repo().findForSignIn(found.email),
				() => repo().findByToken("CODE-123"),
				() => repo().findByBvn(found.bvn),
				() => repo().findAgent(),
				() =>
					repo().create({
						firstName: "X",
						lastName: "Y",
						email: "x@y.test",
						telephone: "1",
						bvn: "1",
						password: "$2a$secret",
					}),
			]) {
				const record = await fn();
				if (record) expect(JSON.stringify(record)).not.toMatch(SECRET);
			}
		});

		it("a session, a profile and a login lookup return only the fields they are for", async () => {
			const user = await id();
			const session = await repo().findForSession(user);
			expect(keys(session)).toEqual(
				[
					"_id",
					"email",
					"firstName",
					"isAdmin",
					"isEmailVerified",
					"lastName",
					"privilege",
					"slug",
					"status",
					"statusText",
					"telephone",
				].sort()
			);
			expect(session.password).toBeUndefined();
			expect(session.token).toBeUndefined();
			expect(session.bvn).toBeUndefined();
			const profile = await repo().findProfile(user);
			expect(keys(profile)).toEqual(
				[
					"_id",
					"bio",
					"email",
					"firstName",
					"gender",
					"isEmailVerified",
					"lastName",
					"lastVisited",
					"privilege",
					"slug",
					"telephone",
				].sort()
			);
			expect(keys(await repo().findProfile(user, true))).toEqual(
				expect.arrayContaining(["referralCode", "isAdmin"])
			);
			const login = await repo().findForLogin(
				(await repo().findById(user)).email
			);
			expect(keys(login)).not.toEqual(expect.arrayContaining(["bio"]));
			expect(login.password).toBeUndefined();
		});

		it("a staff role is in the session and the profile, and null takes it away again", async () => {
			const staff = await id({
				privilege: "agent",
				bvn: undefined,
				staffRole: "finance",
			});
			expect((await repo().findForSession(staff)).staffRole).toBe("finance");
			expect((await repo().findProfile(staff)).staffRole).toBe("finance");
			expect((await repo().setStaffRole(staff, "support")).staffRole).toBe(
				"support"
			);
			const after = await repo().setStaffRole(staff, null);
			expect(after.staffRole ?? null).toBeNull();
			expect((await repo().findForSession(staff)).staffRole).toBeUndefined();
		});

		it("a person cannot give themselves a staff role with their profile", async () => {
			const staff = await id({
				privilege: "agent",
				bvn: undefined,
				staffRole: "support",
			});
			await repo().updateProfile(staff, { bio: "hi", staffRole: null });
			expect(await repo().findById(staff)).toMatchObject({
				bio: "hi",
				staffRole: "support",
			});
		});

		it("the agent's views of a person leave out the hash, the code and the BVN, and show the wallet without its PIN", async () => {
			const user = await id();
			const wallet = await w().newWallet(user, "W-1");
			await repo().setWallet(user, wallet);
			const view = await repo().findForAdmin(user);
			expect(view.password).toBeUndefined();
			expect(view.token).toBeUndefined();
			expect(view.bvn).toBeUndefined();
			expect(view.wallet.wallet_id).toBe("W-1");
			expect(JSON.stringify(view)).not.toMatch(SECRET);
			expect(json(view).wallet.wallet_pin).toBe(true); // whether one is set, never the hash
		});
	});

	describe("looking a person up", () => {
		it("by e-mail, telephone, BVN, code and referral code: exactly", async () => {
			const user = await id({
				email: "Exact@Example.test",
				telephone: "08011112222",
				bvn: "BVN1",
				token: "TOK1",
				referralCode: "RC1",
			});
			for (const find of [
				() => repo().findByEmail("Exact@Example.test"),
				() => repo().findByTelephone("08011112222"),
				() => repo().findByBvn("BVN1"),
				() => repo().findByToken("TOK1"),
				() => repo().findByReferralCode("RC1"),
				() => repo().findForSignIn("08011112222"),
			])
				expect(text((await find())._id)).toBe(user);
			for (const find of [
				() => repo().findByEmail("exact@example.test"),
				() => repo().findByTelephone("0801111222"),
				() => repo().findByBvn("bvn1"),
				() => repo().findByToken("tok1"),
				() => repo().findByReferralCode("rc1"),
			])
				expect(await find()).toBeNull();
		});

		it("signing in: by telephone, or by e-mail in any letter case when it was stored in lower case", async () => {
			const user = await id({
				email: "lower@example.test",
				telephone: "08099998888",
			});
			expect(text((await repo().findForSignIn("LOWER@Example.TEST"))._id)).toBe(
				user
			);
			expect(text((await repo().findForSignIn("08099998888"))._id)).toBe(user);
			expect(await repo().findForSignIn("nobody@example.test")).toBeNull();
		});

		it("a lookup value that is not a non-empty string finds nobody: an object is never an operator (ISS-0056)", async () => {
			await id({ token: "" });
			for (const bad of [
				{ $ne: "" },
				{ $regex: "." },
				{ $gt: "" },
				"",
				undefined,
				null,
				12,
				["a"],
			]) {
				expect(await repo().findByEmail(bad as any)).toBeNull();
				expect(await repo().findByTelephone(bad as any)).toBeNull();
				expect(await repo().findByBvn(bad as any)).toBeNull();
				expect(await repo().findByToken(bad as any)).toBeNull();
				expect(await repo().findAwaitingActivation(bad as any)).toBeNull();
				expect(
					await repo().findAwaitingReset(bad as any, bad as any, new Date(0))
				).toBeNull();
				expect(await repo().findByReferralCode(bad as any)).toBeNull();
				expect(await repo().findForSignIn(bad as any)).toBeNull();
				expect(await repo().findForLogin(bad as any)).toBeNull();
			}
		});

		it("a BVN somebody else has: not your own", async () => {
			const a = await id({ bvn: "SHARED" });
			const b = await id({ bvn: "OTHER" });
			expect(await repo().findByBvnExcept("SHARED", a)).toBeNull();
			expect(text((await repo().findByBvnExcept("SHARED", b))._id)).toBe(a);
		});

		it("a code belongs to an activation or to a reset, and not to the other", async () => {
			const waiting = await id({ token: "ACT-1", isEmailVerified: false });
			const verified = await id({ token: "ACT-2", isEmailVerified: true });
			const resetting = await id({ email: "resetting@example.test" });
			await repo().startReset(resetting, "RST-1");
			const lately = new Date(Date.now() - 60_000);
			const reset = (email: string, code: string, since = lately) =>
				repo().findAwaitingReset(email, code, since);
			expect(text((await repo().findAwaitingActivation("ACT-1"))._id)).toBe(
				waiting
			);
			expect(await repo().findAwaitingActivation("ACT-2")).toBeNull();
			expect(await repo().findAwaitingActivation("RST-1")).not.toBeNull();
			expect(text((await reset("resetting@example.test", "RST-1"))._id)).toBe(
				resetting
			);
			// only with the address it was sent to, and only while it is new
			expect(await reset("another@example.test", "RST-1")).toBeNull();
			expect(
				await reset(
					"resetting@example.test",
					"RST-1",
					new Date(Date.now() + 60_000)
				)
			).toBeNull();
			const activating = await repo().findAwaitingActivation("ACT-1");
			expect(await reset(activating.email, "ACT-1")).toBeNull();
			expect(text((await repo().findByToken("ACT-2"))._id)).toBe(verified);
		});

		it("the agent, administrators other than some e-mails, and everyone with a privilege", async () => {
			const agent = await id({
				privilege: "agent",
				bvn: undefined,
				isAdmin: true,
				email: "boss@example.test",
			});
			const admin = await id({ isAdmin: true, email: "admin@example.test" });
			await id({ privilege: "reseller" });
			await id({ privilege: "reseller" });
			expect(text((await repo().findAgent())._id)).toBe(agent);
			expect(
				(await repo().findAdminsExcept(["boss@example.test"])).map(u =>
					text(u._id)
				)
			).toEqual([admin]);
			expect((await repo().findAdminsExcept([])).length).toBe(2);
			expect((await repo().findByPrivilege("reseller")).length).toBe(2);
			expect((await repo().findByPrivilege()).length).toBe(4);
			expect(JSON.stringify(await repo().findByPrivilege())).not.toMatch(
				SECRET
			);
		});

		it("a person who is not there is null, and so is everything done to them", async () => {
			const nobody = "a".repeat(24);
			expect(await repo().findById(nobody)).toBeNull();
			expect(await repo().findProfile(nobody)).toBeNull();
			expect(await repo().findForSession(nobody)).toBeNull();
			expect(await repo().findForAdmin(nobody)).toBeNull();
			for (const done of [
				() => repo().setToken(nobody, "x"),
				() => repo().setPassword(nobody, "x"),
				() => repo().setStatus(nobody, true),
				() => repo().setPrivilege(nobody, "agent"),
				() => repo().updateProfile(nobody, { bio: "x" }),
				() => repo().touchLastVisited(nobody),
				() => repo().remove(nobody),
			])
				expect(await done()).toBeNull();
		});
	});

	describe("changing a person: who gets the record as it WAS and who as it BECAME", () => {
		it("the ones that answer with the record as it was", async () => {
			const user = await id({ bvn: "OLD", token: "OLDTOK", bio: "old bio" });
			expect(await repo().setBvn(user, "NEW")).toMatchObject({ bvn: "OLD" });
			expect(await repo().setToken(user, "NEWTOK")).toMatchObject({
				token: "OLDTOK",
			});
			expect(
				await repo().updateProfile(user, { bio: "new bio" })
			).toMatchObject({ bio: "old bio" });
			expect(
				await repo().setContact(user, { telephone: "0899" })
			).toMatchObject({ telephone: expect.stringMatching(/^0803/) });
			expect(await repo().startReset(user, "RESET")).toMatchObject({
				token: "NEWTOK",
				isToReset: false,
			});
			const was = await repo().touchLastVisited(user);
			expect(was.lastVisited).toBeInstanceOf(Date);
			expect(await repo().findById(user)).toMatchObject({
				bvn: "NEW",
				token: "RESET",
				isToReset: true,
				bio: "new bio",
				telephone: "0899",
			});
		});

		it("the ones that answer with the record as it became", async () => {
			const user = await id({
				isEmailVerified: false,
				status: false,
				statusText: "pending",
				token: "T",
				privilege: "user",
			});
			expect(await repo().setPassword(user, "$2a$new")).toMatchObject({
				password: "$2a$new",
			});
			expect(await repo().setStatus(user, true)).toMatchObject({
				status: true,
				statusText: "activated",
			});
			expect(await repo().setStatus(user, false)).toMatchObject({
				status: false,
				statusText: "suspended",
			});
			expect(await repo().setPrivilege(user, "reseller")).toMatchObject({
				privilege: "reseller",
			});
			expect(await repo().activate(user, "$2a$chosen")).toMatchObject({
				isEmailVerified: true,
				token: "",
				status: true,
				statusText: "activated",
				password: "$2a$chosen",
			});
			expect(
				await repo().revertToPending(user, {
					token: "T",
					password: "$2a$secret",
				})
			).toMatchObject({
				isEmailVerified: false,
				token: "T",
				password: "$2a$secret",
				status: false,
				statusText: "pending",
			});
			await repo().startReset(user, "RS");
			expect(await repo().finishReset(user, "$2a$reset")).toMatchObject({
				password: "$2a$reset",
				isToReset: false,
				token: "",
			});
		});

		it("only what is given changes, and a field the person does not have is ignored", async () => {
			const user = await id({ bio: "keep", gender: "f" });
			await repo().updateProfile(user, {
				firstName: "Bea",
				nonsense: "x",
			} as any);
			const found = await repo().findById(user);
			expect(found).toMatchObject({
				firstName: "Bea",
				bio: "keep",
				gender: "f",
				lastName: "Obi",
			});
			expect(found.nonsense).toBeUndefined();
			expect(found.slug).toBe("obi-bea");
		});

		it("a picture and a wallet: the record shows the picture (url, type, format) and the wallet's id", async () => {
			const user = await id();
			const picture = await w().newContent(user);
			const wallet = await w().newWallet(user, "W-2");
			await repo().setAvatar(user, picture);
			const wasLinked = await repo().setWallet(user, wallet);
			expect(text(wasLinked.wallet)).toBe(wallet);
			const found = await repo().findById(user);
			expect(found.avatar).toMatchObject({
				url: "https://img.example.test/a.jpg",
				type: "image",
				format: "jpg",
			});
			expect(text(found.avatar._id)).toBe(picture);
			expect(text(found.wallet)).toBe(wallet);
			expect(text((await repo().findForSession(user)).avatar._id)).toBe(
				picture
			);
			expect((await repo().findProfile(user)).avatar.url).toBe(
				"https://img.example.test/a.jpg"
			);
		});

		it("a person with no picture has none, not an empty one", async () => {
			const found = await repo().findById(await id());
			expect(found.avatar ?? null).toBeNull();
			expect(found.wallet ?? null).toBeNull();
		});
	});

	describe("removing a person", () => {
		it("takes the person and the wallet that belongs to them, and answers with the person once", async () => {
			const user = await id();
			await w().newWallet(user, "W-GONE");
			const other = await id();
			await w().newWallet(other, "W-STAYS");
			const removed = await repo().remove(user);
			expect(text(removed._id)).toBe(user);
			expect(await repo().findById(user)).toBeNull();
			expect(await w().countWallets()).toBe(1);
			expect(await repo().remove(user)).toBeNull();
			expect(await repo().findById(other)).not.toBeNull();
		});

		it("a person with no wallet is removed all the same", async () => {
			const user = await id();
			expect(await repo().remove(user)).not.toBeNull();
			expect(await w().countUsers()).toBe(0);
		});
	});

	describe("the lists the agent reads", () => {
		const seed = async () => {
			const agent = await id({
				privilege: "agent",
				bvn: undefined,
				firstName: "Boss",
				lastName: "Man",
			});
			const ada = await id({
				firstName: "Ada",
				lastName: "Obi",
				email: "ada.obi@example.test",
			});
			const bob = await id({
				firstName: "Bob",
				lastName: "Eze",
				email: "bob@example.test",
				privilege: "reseller",
			});
			const sup = await id({
				firstName: "Sue",
				lastName: "Per",
				privilege: "superadmin",
			});
			for (const [user, day] of [
				[agent, 1],
				[ada, 2],
				[bob, 3],
				[sup, 4],
			] as const)
				await w().backdate(user, new Date(2025, 0, day));
			await repo().setWallet(ada, await w().newWallet(ada, "W-ADA"));
			return { agent, ada, bob, sup };
		};

		it("customers: everyone but agents, newest first, with their wallets and no secret, and how many there are", async () => {
			const { ada, bob, sup } = await seed();
			const page = await repo().pageOfCustomers(undefined, {});
			expect(page.total).toBe(3);
			expect(page.data.map(u => text(u._id))).toEqual([sup, bob, ada]);
			expect(page.data[2].wallet.wallet_id).toBe("W-ADA");
			expect(JSON.stringify(page.data)).not.toMatch(SECRET);
			expect(
				(await repo().allCustomers(undefined)).map(u => text(u._id))
			).toEqual([sup, bob, ada]);
			expect(JSON.stringify(await repo().allCustomers(undefined))).not.toMatch(
				SECRET
			);
		});

		it("customers: a word found in a name, e-mail or telephone number, in any letter case; paged and sorted", async () => {
			const { ada, bob } = await seed();
			const find = async (word: string) =>
				(await repo().pageOfCustomers(word, {})).data.map(u => text(u._id));
			expect(await find("OBI")).toEqual([ada]);
			expect(await find("bob@")).toEqual([bob]);
			expect(await find("nobody-at-all")).toEqual([]);
			expect(
				(
					await repo().pageOfCustomers(undefined, { limit: 1, page: 2 })
				).data.map(u => text(u._id))
			).toEqual([bob]);
			expect(
				(
					await repo().pageOfCustomers(undefined, { sort: "firstName" })
				).data.map(u => u.firstName)
			).toEqual(["Ada", "Bob", "Sue"]);
			expect((await repo().pageOfCustomers("a", {})).total).toBeGreaterThan(0);
		});

		it("who holds money: everyone but the agent and the super administrator, with their wallets", async () => {
			const { ada, bob } = await seed();
			const holders = await repo().withWallets();
			expect(holders.map(u => text(u._id)).sort()).toEqual([ada, bob].sort());
			expect(holders.find(u => text(u._id) === ada).wallet.wallet_id).toBe(
				"W-ADA"
			);
			expect(JSON.stringify(holders)).not.toMatch(SECRET);
		});

		it("the ids of everyone a word matches (name, e-mail, telephone), in any letter case", async () => {
			const { ada, agent } = await seed();
			expect((await repo().idsMatching("obi")).map(text)).toEqual([ada]);
			expect((await repo().idsMatching("BOSS")).map(text)).toEqual([agent]);
			expect(await repo().idsMatching("zzzz")).toEqual([]);
		});
	});
}
