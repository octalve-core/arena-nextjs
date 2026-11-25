// What the notification, referral, bonus, webhook and become-agent repositories must do on whichever database answers
// (ADR 0015, rule 2). Run by tests/integration/people-records-repositories.test.ts (MongoDB) and
// tests/postgres/people-records-repositories.test.ts (PostgreSQL). All five are records ABOUT people: most of what is
// checked is who is shown with them, and that no secret of a person comes along.
import { describe, expect, it } from "vitest";
import type { BecomeAgentRepository } from "@/server/repositories/become-agent.repository";
import type { BonusRepository } from "@/server/repositories/bonus.repository";
import type { NotificationRepository } from "@/server/repositories/notification.repository";
import type { ReferralRepository } from "@/server/repositories/referral.repository";
import type { WebhookRepository } from "@/server/repositories/webhook.repository";

export interface PeopleWorld {
	notification: NotificationRepository;
	referral: ReferralRepository;
	bonus: BonusRepository;
	webhook: WebhookRepository;
	becomeAgent: BecomeAgentRepository;
	/** A person with a password hash, a code and a BVN (none may ever come back), and a wallet. */
	newUser(overrides?: Record<string, any>): Promise<string>;
	newTransaction(user: string, fields?: Record<string, any>): Promise<string>;
	/** A stored picture that is now this person's avatar. */
	giveAvatar(user: string): Promise<string>;
	removeUser(user: string): Promise<void>;
	backdate(
		model: "notification" | "referral" | "bonus" | "becomeAgent",
		id: unknown,
		at: Date
	): Promise<void>;
	count(
		model: "notification" | "referral" | "bonus" | "webhook" | "becomeAgent"
	): Promise<number>;
}

const text = (value: unknown) => String(value);
const ids = (list: any[]) => list.map(x => text(x._id ?? x));
const json = (value: unknown) => JSON.parse(JSON.stringify(value));
const SECRET = /\$2a\$secret|CODE-123|22222222222|"password"|"token"|"bvn"/;

export function peopleRecordsContract(world: () => PeopleWorld) {
	const w = () => world();
	const nobody = "a".repeat(24);

	describe("notifications", () => {
		const repo = () => w().notification;
		const send = (
			user: string,
			recipients: string[],
			fields: Record<string, any> = {}
		) => repo().create({ user, recipients, message: "hello", ...fields });

		it("keeps what it is given and defaults the rest; the lists are lists of ids", async () => {
			const from = await w().newUser();
			const a = await w().newUser();
			const b = await w().newUser();
			const made = await send(from, [a, b], {
				title: "Hi",
				id: "REF-1",
				priority: true,
			});
			const found = await repo().findById(made._id);
			expect(found).toMatchObject({
				message: "hello",
				title: "Hi",
				id: "REF-1",
				priority: true,
				fromAdmin: false,
				type: "notification",
				domain: "live",
				channel: "auth",
			});
			expect(text(found.user)).toBe(from);
			expect(found.recipients.map(text)).toEqual([a, b]);
			expect(found.isRead).toEqual([]);
			expect(found.isDeliveredTo).toEqual([]);
			expect(found.isNotifiedTo).toEqual([]);
			expect((await send(from, [a])).id ?? "").toBe("");
		});

		it("refuses a notification without a message, and a list that holds what is no id", async () => {
			const from = await w().newUser();
			await expect(
				repo().create({ user: from, recipients: [] })
			).rejects.toBeTruthy();
			await expect(send(from, ["nobody"])).rejects.toBeTruthy();
			expect(await w().count("notification")).toBe(0);
		});

		it("remove answers with the notification, once; nobody is null", async () => {
			const from = await w().newUser();
			const made = await send(from, []);
			expect(text((await repo().remove(made._id))._id)).toBe(text(made._id));
			expect(await repo().remove(made._id)).toBeNull();
			expect(await repo().findById(nobody)).toBeNull();
		});

		it("finds one that was sent to a person (as a notification), and one sent to that person alone", async () => {
			const from = await w().newUser();
			const a = await w().newUser();
			const b = await w().newUser();
			const both = await send(from, [a, b]);
			const alone = await send(from, [a]);
			const other = await send(from, [a], { type: "message" });
			const none = await send(from, [b]);
			expect(text((await repo().findAddressedTo(both._id, a))._id)).toBe(
				text(both._id)
			);
			expect(await repo().findAddressedTo(none._id, a)).toBeNull();
			expect(await repo().findAddressedTo(other._id, a)).toBeNull(); // not a notification
			expect(text((await repo().findSentOnlyTo(alone._id, a))._id)).toBe(
				text(alone._id)
			);
			expect(await repo().findSentOnlyTo(both._id, a)).toBeNull(); // sent to two
			expect(await repo().findSentOnlyTo(alone._id, b)).toBeNull();
			expect(ids(await repo().allAddressedTo(a))).toEqual(
				[both, alone].map(n => text(n._id))
			);
			expect(await repo().findInDomain(both._id, "live")).not.toBeNull();
			expect(await repo().findInDomain(both._id, "test")).toBeNull();
		});

		it("the pages: incoming, outgoing, and what an agent sees about a person, newest first, with who sent and who got it", async () => {
			const agent = await w().newUser({
				firstName: "Boss",
				privilege: "agent",
			});
			const ada = await w().newUser({ firstName: "Ada", lastName: "Obi" });
			const bob = await w().newUser({ firstName: "Bob", lastName: "Eze" });
			const n1 = await send(ada, [agent], { title: "one" });
			const n2 = await send(agent, [ada, bob], {
				title: "two",
				fromAdmin: true,
			});
			const n3 = await send(agent, [ada], { title: "three", fromAdmin: true });
			const n4 = await send(bob, [ada], { title: "four", type: "message" });
			for (const [n, day] of [
				[n1, 1],
				[n2, 2],
				[n3, 3],
				[n4, 4],
			] as const)
				await w().backdate("notification", n._id, new Date(2025, 0, day));
			const titles = (r: any) => r.data.map((d: any) => d.title);
			const incoming = await repo().pageIncoming(ada, {});
			expect(titles(incoming)).toEqual(["three", "two"]); // newest first; "four" is not a notification
			expect(incoming.total).toBe(2);
			expect(titles(await repo().pageOutgoing(ada, {}))).toEqual(["one"]);
			expect(titles(await repo().pageOutgoing(agent, {}))).toEqual([
				"three",
				"two",
			]);
			expect(titles(await repo().pageOutgoing(bob, {}))).toEqual([]); // "four" is not a notification
			expect(titles(await repo().pageForRecipient(ada, {}))).toEqual([
				"three",
				"two",
			]);
			expect(titles(await repo().pageForRecipient(bob, {}))).toEqual(["two"]);
			// who is shown
			const two = incoming.data[1];
			expect(two.user).toMatchObject({ firstName: "Boss", privilege: "agent" });
			expect(text(two.user._id)).toBe(agent);
			expect(two.recipients.map((p: any) => p.firstName)).toEqual([
				"Ada",
				"Bob",
			]); // in the order they were given
			expect(Object.keys(json(two.user)).sort()).toEqual(
				[
					"_id",
					"email",
					"firstName",
					"isEmailVerified",
					"isVerified",
					"lastName",
					"privilege",
					"slug",
				]
					.filter(k => k in json(two.user))
					.sort()
			);
			expect(JSON.stringify(incoming)).not.toMatch(SECRET);
			// paging and sorting
			expect(
				titles(await repo().pageIncoming(ada, { limit: 1, page: 2 }))
			).toEqual(["two"]);
			expect(titles(await repo().pageIncoming(ada, { sort: "title" }))).toEqual(
				["three", "two"]
			);
		});

		it("a person who no longer exists is left out of the people shown, not shown as nothing", async () => {
			const from = await w().newUser();
			const gone = await w().newUser();
			const stays = await w().newUser({ firstName: "Stays" });
			await send(from, [gone, stays], { title: "t" });
			await w().removeUser(gone);
			const page = await repo().pageOutgoing(from, {});
			expect(page.data[0].recipients.map((p: any) => p.firstName)).toEqual([
				"Stays",
			]);
			const one = await repo().findWithPeople(page.data[0]._id);
			expect(one.recipients).toHaveLength(1);
		});

		it("the avatar of a person is shown as a picture", async () => {
			const from = await w().newUser();
			const to = await w().newUser();
			const picture = await w().giveAvatar(to);
			await send(from, [to]);
			const shown = (await repo().pageOutgoing(from, {})).data[0].recipients[0];
			expect(shown.avatar).toMatchObject({
				url: "https://img.example.test/a.jpg",
			});
			expect(text(shown.avatar._id)).toBe(picture);
		});

		it("adds a person to a list once, answering with the notification as it was; the other lists are untouched", async () => {
			const from = await w().newUser();
			const a = await w().newUser();
			const b = await w().newUser();
			const made = await send(from, [a, b]);
			const was = await repo().addReader(made, "isRead", a);
			expect(was.isRead).toEqual([]);
			await repo().addReader(
				{ ...(await repo().findById(made._id)) },
				"isRead",
				a
			); // again: still once
			await repo().addReader(await repo().findById(made._id), "isRead", b);
			await repo().addReader(
				await repo().findById(made._id),
				"isNotifiedTo",
				a
			);
			const now = await repo().findById(made._id);
			expect(now.isRead.map(text).sort()).toEqual([a, b].sort());
			expect(now.isNotifiedTo.map(text)).toEqual([a]);
			expect(now.isDeliveredTo).toEqual([]);
		});

		it("takes a person out of what was sent to them: the recipients, who read it and who it reached; not who was notified", async () => {
			const from = await w().newUser();
			const a = await w().newUser();
			const b = await w().newUser();
			const mine = await send(from, [a, b], {
				isRead: [a, b],
				isDeliveredTo: [a],
				isNotifiedTo: [a],
			});
			const message = await send(from, [a], { type: "message" });
			const theirs = await send(from, [b]);
			await repo().removeFor(a);
			const after = await repo().findById(mine._id);
			expect(after.recipients.map(text)).toEqual([b]);
			expect(after.isRead.map(text)).toEqual([b]);
			expect(after.isDeliveredTo).toEqual([]);
			expect(after.isNotifiedTo.map(text)).toEqual([a]);
			expect((await repo().findById(message._id)).recipients.map(text)).toEqual(
				[a]
			);
			expect((await repo().findById(theirs._id)).recipients.map(text)).toEqual([
				b,
			]);
			expect(await repo().removeFor(a)).toBeTruthy(); // nothing left to remove is not a failure
		});
	});

	describe("referrals", () => {
		const repo = () => w().referral;
		it("records who brought whom, once per person brought in", async () => {
			const boss = await w().newUser();
			const ada = await w().newUser();
			const made = await repo().create(ada, boss);
			expect(text(made.user)).toBe(ada);
			expect(text(made.referee)).toBe(boss);
			expect(text((await repo().findByUser(ada)).referee)).toBe(boss);
			expect(await repo().findByUser(boss)).toBeNull();
			await expect(
				repo().create(ada, await w().newUser())
			).rejects.toBeTruthy();
			expect(await w().count("referral")).toBe(1);
		});

		it("a page of them, all or one referrer's, newest first, with both people's names and no secret", async () => {
			const boss = await w().newUser({ firstName: "Boss" });
			const other = await w().newUser({ firstName: "Other" });
			const ada = await w().newUser({ firstName: "Ada" });
			const bob = await w().newUser({ firstName: "Bob" });
			const cy = await w().newUser({ firstName: "Cy" });
			for (const [user, referee, day] of [
				[ada, boss, 1],
				[bob, boss, 2],
				[cy, other, 3],
			] as const) {
				const made = await repo().create(user, referee);
				await w().backdate("referral", made._id, new Date(2025, 0, day));
			}
			const all = await repo().page(undefined, {});
			expect(all.total).toBe(3);
			expect(all.data.map(r => r.user.firstName)).toEqual(["Cy", "Bob", "Ada"]);
			expect(all.data[2].referee).toMatchObject({ firstName: "Boss" });
			expect(Object.keys(json(all.data[2].user)).sort()).toEqual(
				["_id", "email", "firstName", "lastName", "telephone"].sort()
			);
			const mine = await repo().page(boss, {});
			expect(mine.total).toBe(2);
			expect(mine.data.map(r => r.user.firstName)).toEqual(["Bob", "Ada"]);
			expect(
				(await repo().page(boss, { limit: 1, page: 2 })).data.map(
					r => r.user.firstName
				)
			).toEqual(["Ada"]);
			expect(JSON.stringify(all)).not.toMatch(SECRET);
		});
	});

	describe("bonuses", () => {
		const repo = () => w().bonus;
		it("keeps what it is given, and a page of a domain shows who gave and who got it, with their wallet ids and no secret", async () => {
			const agent = await w().newUser({
				firstName: "Boss",
				privilege: "agent",
				isAdmin: true,
			});
			const ada = await w().newUser({ firstName: "Ada" });
			const bob = await w().newUser({ firstName: "Bob" });
			await w().giveAvatar(ada);
			const made = await repo().create({
				user: agent,
				recipients: [ada, bob],
				title: "Welcome",
				amount: 250.5,
				description: "d",
				category: "all",
				deviceProperties: { os: "linux" },
			});
			await repo().create({
				user: agent,
				recipients: [ada],
				title: "Test one",
				amount: 5,
				domain: "test",
			});
			expect(made).toMatchObject({
				title: "Welcome",
				amount: 250.5,
				domain: "live",
				channel: "auth",
				category: "all",
				deviceProperties: { os: "linux" },
			});
			const page = await repo().pageOfDomain("live", {});
			expect(page.total).toBe(1);
			const shown = page.data[0];
			expect(shown.user).toMatchObject({
				firstName: "Boss",
				privilege: "agent",
				isAdmin: true,
			});
			expect(shown.recipients.map((p: any) => p.firstName)).toEqual([
				"Ada",
				"Bob",
			]);
			expect(shown.recipients[0].avatar.url).toBe(
				"https://img.example.test/a.jpg"
			);
			expect(text(shown.recipients[0].wallet)).toMatch(/^[0-9a-f]{24}$/);
			expect(JSON.stringify(page)).not.toMatch(SECRET);
			expect((await repo().pageOfDomain("test", {})).total).toBe(1);
		});

		it("refuses a bonus without a title or an amount; newest first; paged", async () => {
			const agent = await w().newUser();
			await expect(
				repo().create({ user: agent, amount: 1 })
			).rejects.toBeTruthy();
			await expect(
				repo().create({ user: agent, title: "t" })
			).rejects.toBeTruthy();
			for (const [title, day] of [
				["a", 1],
				["b", 2],
				["c", 3],
			] as const) {
				const made = await repo().create({
					user: agent,
					title,
					amount: 1,
					recipients: [],
				});
				await w().backdate("bonus", made._id, new Date(2025, 0, day));
			}
			expect(
				(await repo().pageOfDomain("live", {})).data.map(b => b.title)
			).toEqual(["c", "b", "a"]);
			expect(
				(await repo().pageOfDomain("live", { limit: 2, page: 2 })).data.map(
					b => b.title
				)
			).toEqual(["a"]);
			expect(
				(await repo().pageOfDomain("live", { sort: "title" })).data.map(
					b => b.title
				)
			).toEqual(["a", "b", "c"]);
		});
	});

	describe("webhooks", () => {
		const repo = () => w().webhook;
		it("records telling a reseller about a transaction, and finds it with the transaction in it", async () => {
			const user = await w().newUser();
			const tx = await w().newTransaction(user, { reference: "TX-HOOK" });
			const made = await repo().create(user, tx);
			expect(text(made.user)).toBe(user);
			expect(made).toMatchObject({ attempt: 0 });
			const found = await repo().forTransaction(user, tx);
			expect(text(found._id)).toBe(text(made._id));
			expect(found.transaction).toMatchObject({
				reference: "TX-HOOK",
				amount: 100,
			});
			expect(text(found.transaction._id)).toBe(tx);
			expect(await repo().forTransaction(user, nobody)).toBeNull();
			expect(await repo().forTransaction(await w().newUser(), tx)).toBeNull();
		});

		it("an attempt is recorded, and the answer is the webhook as it was", async () => {
			const user = await w().newUser();
			const tx = await w().newTransaction(user);
			const made = await repo().create(user, tx);
			const was = await repo().recordAttempt(made._id, {
				attempt: 2,
				code: 500,
				response: { error: "down" },
			});
			expect(was.attempt).toBe(0);
			const now = await repo().forTransaction(user, tx);
			expect(now).toMatchObject({
				attempt: 2,
				code: 500,
				response: { error: "down" },
			});
			expect(
				await repo().recordAttempt(nobody, {
					attempt: 1,
					code: 200,
					response: {},
				})
			).toBeNull();
		});
	});

	describe("requests to become a reseller or top user", () => {
		const repo = () => w().becomeAgent;
		const ask = (user: string, fields: Record<string, any> = {}) =>
			repo().create({
				user,
				businessName: `Biz ${Math.random()}`,
				stateOfResidence: "Lagos",
				privilege: "reseller",
				...fields,
			});

		it("keeps what it is given, trims, and starts unanswered; refuses what is missing", async () => {
			const user = await w().newUser();
			const made = await ask(user, {
				businessName: "  Acme  ",
				ninNumber: " 123 ",
				websiteURL: "https://acme.test",
			});
			expect(await repo().findById(made._id)).toMatchObject({
				businessName: "Acme",
				ninNumber: "123",
				websiteURL: "https://acme.test",
				status: false,
				statusText: "pending",
				privilege: "reseller",
			});
			for (const missing of [
				"businessName",
				"stateOfResidence",
				"privilege",
				"user",
			])
				await expect(ask(user, { [missing]: undefined })).rejects.toBeTruthy();
			expect(await w().count("becomeAgent")).toBe(1);
		});

		it("finds a person's open request for a level, and an approved one that holds a business name", async () => {
			const ada = await w().newUser();
			const bob = await w().newUser();
			const open = await ask(ada, { privilege: "reseller" });
			await ask(ada, { privilege: "topuser" });
			expect(text((await repo().findPendingFor(ada, "reseller"))._id)).toBe(
				text(open._id)
			);
			expect(await repo().findPendingFor(bob, "reseller")).toBeNull();
			const named = await ask(bob, { businessName: "Taken Ltd" });
			expect(await repo().findApprovedByBusinessName("Taken Ltd")).toBeNull(); // not approved yet
			await repo().respond(named._id, "approved");
			expect(
				text((await repo().findApprovedByBusinessName("Taken Ltd"))._id)
			).toBe(text(named._id));
			expect(await repo().findPendingFor(bob, "reseller")).toBeNull(); // answered
			const refused = await ask(ada, { businessName: "Refused Ltd" });
			await repo().respond(refused._id, "declined");
			expect(await repo().findApprovedByBusinessName("Refused Ltd")).toBeNull(); // answered, but not approved
			expect(await repo().findApprovedByBusinessName("taken ltd")).toBeNull();
		});

		it("the agent's list: every request with the person who made it, and no secret", async () => {
			const ada = await w().newUser({ firstName: "Ada", lastName: "Obi" });
			await w().giveAvatar(ada);
			const made = await ask(ada);
			const list = await repo().listDetailed();
			expect(list).toHaveLength(1);
			expect(list[0].user).toMatchObject({ firstName: "Ada", lastName: "Obi" });
			expect(list[0].user.avatar.url).toBe("https://img.example.test/a.jpg");
			expect(Object.keys(json(list[0].user)).sort()).toEqual(
				["_id", "avatar", "email", "firstName", "lastName", "privilege"].sort()
			);
			expect(JSON.stringify(list)).not.toMatch(SECRET);
			expect(text((await repo().findDetailed(made._id)).user._id)).toBe(ada);
			expect(await repo().findDetailed(nobody)).toBeNull();
		});

		it("answering is a claim: only while unanswered, and the answer is the request as it was", async () => {
			const user = await w().newUser();
			const made = await ask(user);
			const was = await repo().respond(made._id, "declined", "not enough");
			expect(was).toMatchObject({ status: false, statusText: "pending" });
			expect(await repo().findById(made._id)).toMatchObject({
				status: true,
				statusText: "declined",
				reason: "not enough",
			});
			expect(await repo().respond(made._id, "approved")).toBeNull();
			expect((await repo().findById(made._id)).statusText).toBe("declined");
			expect(await repo().respond(nobody, "approved")).toBeNull();
		});

		it("an answer can be undone, and then given again", async () => {
			const user = await w().newUser();
			const made = await ask(user);
			await repo().respond(made._id, "approved");
			const was = await repo().reopen(made._id);
			expect(was).toMatchObject({ status: true, statusText: "approved" });
			expect(await repo().findById(made._id)).toMatchObject({
				status: false,
				statusText: "pending",
			});
			expect(await repo().respond(made._id, "declined")).not.toBeNull();
			expect(await repo().reopen(nobody)).toBeNull();
		});

		it("twenty answers at the same moment: exactly one goes on to charge the fee", async () => {
			const user = await w().newUser();
			const made = await ask(user);
			const results = await Promise.all(
				Array.from({ length: 20 }, () => repo().respond(made._id, "approved"))
			);
			expect(results.filter(Boolean)).toHaveLength(1);
		});
	});
}
