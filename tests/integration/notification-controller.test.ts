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

// ADR 0015, stage 1: the notification module reads and changes notifications through repositories. These tests
// drive the real controllers against a real MongoDB, and were written (and passed) BEFORE the move.
const DB = `arena_it_notification_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");

let controller: typeof import("@/server/modules/notification/notification.controller");
let ApiResponse: typeof import("@/server/http/response").ApiResponse;
let User: any, Notification: any;

beforeAll(async () => {
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	controller =
		await import("@/server/modules/notification/notification.controller");
	({ ApiResponse } = await import("@/server/http/response"));
	User = (await import("@/server/models/user.model")).default;
	Notification = (await import("@/server/models/notification.model")).default;
	for (const m of [User, Notification]) await m.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const m of [User, Notification]) await m.deleteMany({});
});

const call = async (
	handler: (req: any, res: any) => Promise<unknown>,
	req: Record<string, unknown>
) => {
	const res = new ApiResponse();
	await handler(
		{
			body: {},
			params: {},
			query: {},
			method: "GET",
			originalUrl: "/it",
			userAuth: "auth",
			userDomain: "live",
			deviceInfo: { os: "test" },
			headers: {},
			...req,
		},
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};

let n = 0;
const person = (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Note",
		lastName: `Person${n}`,
		email: `note${n}@example.test`,
		telephone: `0807400${String(n).padStart(4, "0")}`,
		bvn: `6666${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		privilege: "user",
		referralCode: `NT${n}`,
		...overrides,
	});
};
const agent = (overrides: object = {}) =>
	person({ privilege: "agent", isAdmin: true, ...overrides });
const as = (u: any, extra: object = {}) => ({ user: u.toObject(), ...extra });
const note = (from: any, to: any[], extra: object = {}) =>
	Notification.create({
		user: from._id,
		recipients: to.map(u => u._id),
		message: "hello",
		...extra,
	});
const stored = (x: any) => Notification.findById(x._id).lean();
const strings = (list: any[]) => list.map(String).sort();
const ids = (...users: any[]) => strings(users.map(u => u._id));
const oid = () => String(new mongoose.Types.ObjectId());

describe("sending a notification (createNotify)", () => {
	const send = (who: any, body: object) =>
		call(controller.createNotify, { ...as(who), method: "POST", body });

	it("needs a recipient that is a real, different person", async () => {
		const ada = await person();
		let r = await send(ada, { message: "hi" });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Recipient required");
		r = await send(ada, { message: "hi", recipients: "nope" });
		expect(r.body.error[0].msg).toBe("Recipient id not valid");
		r = await send(ada, { message: "hi", recipients: oid() });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("No notification receivers");
		r = await send(ada, { message: "hi", recipients: String(ada._id) });
		expect(r.body.error[0].msg).toBe(
			"You cannot send notification to yourself"
		);
		expect(await Notification.countDocuments()).toBe(0);
	});

	it("sends to one person, answering with both people (and nothing private)", async () => {
		const ada = await person({ firstName: "Ada", lastName: "Obi" });
		const bo = await person({ firstName: "Bo", lastName: "Lee" });
		const r = await send(ada, {
			message: "see you",
			recipients: String(bo._id),
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Notification sent to Bo Lee");
		expect(r.body.data).toMatchObject({
			message: "see you",
			priority: false,
			type: "notification",
			isRead: [],
			isDeliveredTo: [],
		});
		expect(r.body.data.user).toMatchObject({
			firstName: "Ada",
			email: ada.email,
			privilege: "user",
		});
		expect(r.body.data.user.password).toBeUndefined();
		expect(r.body.data.user.telephone).toBeUndefined();
		expect(r.body.data.recipients).toHaveLength(1);
		expect(r.body.data.recipients[0]).toMatchObject({ firstName: "Bo" });
		const row = await Notification.findOne({}).lean();
		expect(String(row.user)).toBe(String(ada._id));
		expect(strings(row.recipients)).toEqual(ids(bo));
	});

	it("a message is required by the record", async () => {
		const ada = await person();
		const bo = await person();
		const r = await send(ada, { recipients: String(bo._id) });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toMatch(/message.*required/i);
		expect(await Notification.countDocuments()).toBe(0);
	});

	it("a customer's `multiple` goes to every agent, not marked urgent", async () => {
		const ada = await person();
		const boss = await agent();
		const boss2 = await agent();
		await person();
		const r = await send(ada, { message: "help", multiple: true });
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Notification sent to admin");
		const row = await Notification.findOne({}).lean();
		expect(strings(row.recipients)).toEqual(ids(boss, boss2));
		expect(row.priority).toBe(false);
	});

	it("an agent's `multiple` goes to everyone, itself included, marked urgent", async () => {
		const boss = await agent();
		const ada = await person();
		const bo = await person();
		const r = await send(boss, { message: "maintenance", multiple: true });
		expect(r.body.msg).toBe("Notification sent to all users");
		const row = await Notification.findOne({}).lean();
		expect(strings(row.recipients)).toEqual(ids(boss, ada, bo));
		expect(row.priority).toBe(true);
	});

	it("a reply marks the notification it answers as read by the replier, only when it was sent to the replier alone", async () => {
		const ada = await person();
		const bo = await person();
		const cy = await person();
		const toAda = await note(bo, [ada]);
		const toAdaAndCy = await note(bo, [ada, cy]);
		await send(ada, {
			message: "re",
			recipients: String(bo._id),
			reply: String(toAda._id),
		});
		expect(strings((await stored(toAda)).isRead)).toEqual(ids(ada));
		await send(ada, {
			message: "re",
			recipients: String(bo._id),
			reply: String(toAdaAndCy._id),
		});
		expect((await stored(toAdaAndCy)).isRead).toHaveLength(0);
		// replying again does not list the person twice
		await send(ada, {
			message: "re again",
			recipients: String(bo._id),
			reply: String(toAda._id),
		});
		expect((await stored(toAda)).isRead).toHaveLength(1);
		// a reply that names nothing real is ignored
		for (const reply of ["nope", oid()]) {
			const r = await send(ada, {
				message: "x",
				recipients: String(bo._id),
				reply,
			});
			expect(r.status).toBe(200);
		}
	});
});

describe("the notifications list (getAllNotifications)", () => {
	const list = (who: any, query: object) =>
		call(controller.getAllNotifications, { ...as(who), query });

	it("refuses a type it does not know, suggesting the two it has", async () => {
		const ada = await person();
		const r = await list(ada, { type: "sideways" });
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Notification type not valid");
		expect(r.body.error[0].suggestions).toEqual(["incoming", "outgoing"]);
	});

	it("`incoming`: what was sent to the person, newest first, with both people; then they are marked delivered", async () => {
		const ada = await person();
		const bo = await person();
		const old = await note(bo, [ada], {
			createdAt: new Date("2024-01-01"),
			message: "old",
		});
		const recent = await note(bo, [ada, bo], {
			createdAt: new Date("2024-06-01"),
			message: "recent",
		});
		await note(bo, [bo]);
		await note(bo, [ada], { type: "message" });
		await note(ada, [bo]);
		const r = await list(ada, { type: "incoming" });
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Notifications successfully retrieved");
		expect(r.body.data.map((x: any) => x.message)).toEqual(["recent", "old"]);
		expect(r.body.data[0].user.firstName).toBe("Note");
		expect(r.body.data[0].recipients).toHaveLength(2);
		expect(r.body.data[0].recipients[0].firstName).toBe("Note");
		expect(r.body.paginate).toMatchObject({
			total: 2,
			result: 2,
			limit: 500,
			page: 1,
		});
		// the answer shows them as they were before this call; the call marks them delivered
		expect(r.body.data[0].isDeliveredTo).toEqual([]);
		expect(strings((await stored(old)).isDeliveredTo)).toEqual(ids(ada));
		expect(strings((await stored(recent)).isDeliveredTo)).toEqual(ids(ada));
		const again = await list(ada, { type: "incoming" });
		expect(again.body.data[0].isDeliveredTo).toHaveLength(1);
		expect((await stored(old)).isDeliveredTo).toHaveLength(1);
	});

	it("`outgoing`: what the person sent, and nothing is marked", async () => {
		const ada = await person();
		const bo = await person();
		const sent = await note(ada, [bo], { message: "mine" });
		await note(bo, [ada]);
		const r = await list(ada, { type: "outgoing" });
		expect(r.body.data.map((x: any) => String(x._id))).toEqual([
			String(sent._id),
		]);
		expect((await stored(sent)).isDeliveredTo).toHaveLength(0);
	});

	it("pages and sorts as asked", async () => {
		const ada = await person();
		const bo = await person();
		for (let i = 0; i < 5; i++)
			await note(bo, [ada], {
				message: `m${i}`,
				createdAt: new Date(Date.UTC(2024, 0, 10 + i)),
			});
		let r = await list(ada, { type: "incoming", limit: "2", page: "2" });
		expect(r.body.data.map((x: any) => x.message)).toEqual(["m2", "m1"]);
		expect(r.body.paginate).toMatchObject({
			total: 5,
			page: 2,
			limit: 2,
			result: 2,
			next: true,
			prev: true,
		});
		r = await list(ada, { type: "incoming", sort: "createdAt" });
		expect(r.body.data[0].message).toBe("m0");
	});
});

describe("an agent reads what the agents sent to a person (getUserNotificationAdmin)", () => {
	it("lists only what an agent sent to that person (ISS-0048), newest first, and not what a customer sent them", async () => {
		const boss = await agent();
		const ada = await person();
		const bo = await person();
		await note(boss, [ada], {
			message: "older from the agent",
			fromAdmin: true,
			createdAt: new Date("2024-01-01"),
		});
		await note(boss, [ada], {
			message: "newer from the agent",
			fromAdmin: true,
			createdAt: new Date("2024-06-01"),
		});
		await note(bo, [ada], { message: "from a customer" });
		await note(boss, [bo], { message: "to somebody else", fromAdmin: true });
		const r = await call(controller.getUserNotificationAdmin, {
			...as(boss),
			params: { id: String(ada._id) },
		});
		expect(r.status).toBe(200);
		expect(r.body.data.map((x: any) => x.message)).toEqual([
			"newer from the agent",
			"older from the agent",
		]);
		expect(r.body.paginate).toMatchObject({ total: 2, limit: 500 });
	});

	it("createNotify marks what an agent sends (one person, or everyone) and not what a customer sends", async () => {
		const boss = await agent();
		const ada = await person();
		const send = (who: any, body: object) =>
			call(controller.createNotify, { ...as(who), method: "POST", body });
		await send(boss, { message: "from boss", recipients: String(ada._id) });
		await send(boss, { message: "to all", multiple: true });
		await send(ada, { message: "from ada", recipients: String(boss._id) });
		await send(ada, { message: "ada to the agents", multiple: true });
		const flags = Object.fromEntries(
			(await Notification.find({}).lean()).map((n: any) => [
				n.message,
				n.fromAdmin,
			])
		);
		expect(flags).toEqual({
			"from boss": true,
			"to all": true,
			"from ada": false,
			"ada to the agents": false,
		});
	});
});

describe("marking (markAsRead, markAsNotified, markAllAsReadForMe)", () => {
	it("marks one as read for the person it was sent to, once, and answers with it", async () => {
		const ada = await person();
		const bo = await person();
		const x = await note(bo, [ada]);
		const mark = () =>
			call(controller.markAsRead, {
				...as(ada),
				method: "PATCH",
				params: { id: String(x._id) },
			});
		const r = await mark();
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Notification marked");
		expect(r.body.data.isRead.map(String)).toEqual(ids(ada));
		expect(r.body.data.user.firstName).toBe("Note");
		await mark();
		expect((await stored(x)).isRead).toHaveLength(1);
	});

	it("marking keeps the people who had already read it", async () => {
		const ada = await person();
		const bo = await person();
		const x = await note(bo, [ada, bo], { isRead: [bo._id] });
		await call(controller.markAsRead, {
			...as(ada),
			params: { id: String(x._id) },
		});
		expect(strings((await stored(x)).isRead)).toEqual(ids(ada, bo));
	});

	it("refuses one that was not sent to the person, or is not a notification, or does not exist", async () => {
		const ada = await person();
		const bo = await person();
		const cy = await person();
		const notMine = await note(bo, [cy]);
		const other = await note(bo, [ada], { type: "message" });
		const mine = await note(bo, [ada]); // a real one of ada's that must stay untouched
		for (const id of [String(notMine._id), String(other._id), oid()]) {
			const r = await call(controller.markAsRead, {
				...as(ada),
				params: { id },
			});
			expect(r.status).toBe(404);
			expect(r.body.error[0].msg).toBe("Notification not found");
		}
		expect((await stored(notMine)).isRead).toHaveLength(0);
		expect((await stored(mine)).isRead).toHaveLength(0);
	});

	it("marks one as notified-to", async () => {
		const ada = await person();
		const bo = await person();
		const x = await note(bo, [ada]);
		const r = await call(controller.markAsNotified, {
			...as(ada),
			method: "PUT",
			params: { id: String(x._id) },
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Notification marked as notified to");
		expect(r.body.data.isNotifiedTo.map(String)).toEqual(ids(ada));
		expect((await stored(x)).isRead).toHaveLength(0);
		const missing = await call(controller.markAsNotified, {
			...as(bo),
			params: { id: String(x._id) },
		});
		expect(missing.status).toBe(404);
	});

	it("marks everything addressed to the person as read, and nothing else", async () => {
		const ada = await person();
		const bo = await person();
		const a = await note(bo, [ada]);
		const b = await note(bo, [ada, bo]);
		const theirs = await note(ada, [bo]);
		const message = await note(bo, [ada], { type: "message" });
		const r = await call(controller.markAllAsReadForMe, {
			...as(ada),
			method: "PUT",
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Notifications marked read successfully");
		expect(strings((await stored(a)).isRead)).toEqual(ids(ada));
		expect(strings((await stored(b)).isRead)).toEqual(ids(ada));
		expect((await stored(theirs)).isRead).toHaveLength(0);
		expect((await stored(message)).isRead).toHaveLength(0);
		await call(controller.markAllAsReadForMe, { ...as(ada) });
		expect((await stored(a)).isRead).toHaveLength(1);
	});
});

describe("removing notifications", () => {
	it("`remove for me` takes the person out of everything addressed to them, leaving the others", async () => {
		const ada = await person();
		const bo = await person();
		const shared = await note(bo, [ada, bo], {
			isRead: [ada._id, bo._id],
			isDeliveredTo: [ada._id, bo._id],
		});
		const alone = await note(bo, [ada], { isRead: [ada._id] });
		const notMine = await note(ada, [bo]);
		const message = await note(bo, [ada], { type: "message" });
		const r = await call(controller.deleteNotificationsForMe, {
			...as(ada),
			method: "PUT",
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Notification removed");
		const after = await stored(shared);
		expect(strings(after.recipients)).toEqual(ids(bo));
		expect(strings(after.isRead)).toEqual(ids(bo));
		expect(strings(after.isDeliveredTo)).toEqual(ids(bo));
		expect(await stored(alone)).toMatchObject({ recipients: [], isRead: [] });
		expect(strings((await stored(notMine)).recipients)).toEqual(ids(bo));
		expect(strings((await stored(message)).recipients)).toEqual(ids(ada));
	});

	const del = (who: any, id: unknown, extra: object = {}) =>
		call(controller.deleteNotifications, {
			...as(who),
			method: "DELETE",
			params: { id: String(id) },
			...extra,
		});

	it("answers 400 for an id that is not one and 404 for one that is nobody's or of another domain", async () => {
		const ada = await person();
		const bo = await person();
		let r = await del(ada, "nope");
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Notification not found");
		r = await del(ada, oid());
		expect(r.status).toBe(404);
		const x = await note(ada, [bo]);
		r = await del(ada, x._id, { userDomain: "test" });
		expect(r.status).toBe(404);
		expect(await stored(x)).not.toBeNull();
	});

	it("a customer deletes only what they sent; an agent (or superadmin) deletes anything", async () => {
		const ada = await person();
		const bo = await person();
		const boss = await agent();
		const sup = await person({ privilege: "superadmin" });
		const mine = await note(ada, [bo]);
		const theirs = await note(bo, [ada]);
		let r = await del(ada, theirs._id);
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe(
			"User not unauthorised to delete this notification"
		);
		expect(await stored(theirs)).not.toBeNull();
		r = await del(ada, mine._id);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Notification successfully deleted");
		expect(await stored(mine)).toBeNull();
		r = await del(boss, theirs._id);
		expect(r.status).toBe(200);
		expect(await stored(theirs)).toBeNull();
		const another = await note(bo, [ada]);
		r = await del(sup, another._id);
		expect(r.status).toBe(200);
		expect(await stored(another)).toBeNull();
	});
});
