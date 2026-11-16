import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

// The whole first-run chain, in-process, against a real MongoDB in a throwaway database:
// setup -> activation PIN in the dev inbox -> activation -> generated password in the inbox -> login.
const DB = `arena_it_first_run_${process.pid}`;
const MONGO = `${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`;
const TOKEN = "integration-setup-token";

vi.stubEnv("APP_ENV", "development");
vi.stubEnv("MONGO_URL", MONGO);
vi.stubEnv("SETUP_TOKEN", TOKEN);
vi.stubEnv("ACCESS_TOKEN_SECRET", "integration-only-secret-0123456789abcdef");
vi.stubEnv("AGENT_ACCOUNT_NAME", "DataArena");
vi.stubEnv("MAIL_USER", "");
vi.stubEnv("MAIL_PASS", "");
vi.stubEnv("MAIL_TRANSPORT", "");
vi.stubEnv("MONNIFY_SECRET_KEY", "");

let handleApi: (request: Request) => Promise<Response>;
let ip = 0;
const call = (path: string, init: RequestInit & { json?: unknown } = {}) =>
	handleApi(
		new Request(`http://localhost:3100/api/v1${path}`, {
			...init,
			headers: {
				"content-type": "application/json",
				"x-real-ip": `10.9.0.${++ip}`,
				...(init.headers as object),
			},
			body: init.json ? JSON.stringify(init.json) : undefined,
		})
	);
const post = (path: string, json: unknown) =>
	call(path, { method: "POST", json });
const inbox = async (to?: string) =>
	(await (await call(`/dev/email-inbox${to ? `?to=${to}` : ""}`)).json()).data;

const owner = {
	firstName: "Ada",
	lastName: "Owner",
	email: "owner@example.test",
	telephone: "08031234567",
	setupToken: TOKEN,
};

beforeAll(async () => {
	({ handleApi } = await import("@/server/http/app"));
	await call("/setup"); // connects, and builds indexes (the unique `wallets.user` index matters here)
	const [{ default: Wallet }, { default: User }] = await Promise.all([
		import("@/server/models/wallet.model"),
		import("@/server/models/user.model"),
	]);
	await Promise.all([Wallet.init(), User.init()]);
});

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});

describe("first-run setup on an empty database", () => {
	it("says setup is needed and what it takes", async () => {
		const body = await (await call("/setup")).json();
		expect(body.data).toEqual({ needed: true, access: "token" });
	});

	it("refuses a missing or wrong token without creating anything", async () => {
		expect((await post("/setup", { ...owner, setupToken: "" })).status).toBe(
			401
		);
		expect(
			(await post("/setup", { ...owner, setupToken: "wrong-token-value" }))
				.status
		).toBe(401);
		expect((await call("/setup")).status).toBe(200);
		expect((await (await call("/setup")).json()).data.needed).toBe(true);
	});

	it("a failed attempt (e-mail already taken) does not lock the site out", async () => {
		const { default: User } = await import("@/server/models/user.model");
		await User.create({
			firstName: "Someone",
			lastName: "Else",
			email: owner.email,
			telephone: "08000000001",
			bvn: "11111111111",
			password: "x",
		});
		const taken = await post("/setup", owner);
		expect(taken.status).toBe(400);
		expect((await taken.json()).error[0].msg).toMatch(/Email exist/);
		await User.deleteOne({ email: owner.email });
		// the lock was released, so the owner can try again
		const { default: SetupLock } =
			await import("@/server/models/setup-lock.model");
		// the response is sent before the lock is deleted, so wait for the release
		await vi.waitFor(async () => {
			expect(await SetupLock.countDocuments()).toBe(0);
		});
	});

	it("two simultaneous setups: exactly one wins (ISS-0018: the agent needs no BVN)", async () => {
		const [a, b] = await Promise.all([
			post("/setup", owner),
			post("/setup", {
				...owner,
				email: "second@example.test",
				telephone: "08031234568",
			}),
		]);
		const statuses = [a.status, b.status];
		expect(statuses.filter(status => status === 201)).toHaveLength(1);
		// the loser is told why: "in progress" (409) or, if it arrived later, "already set up" (400)
		expect(statuses.find(status => status !== 201)).toBeGreaterThanOrEqual(400);
		const { default: User } = await import("@/server/models/user.model");
		expect(await User.countDocuments({ privilege: "agent" })).toBe(1);
	});

	it("is closed once an agent exists", async () => {
		expect((await (await call("/setup")).json()).data.needed).toBe(false);
		const again = await post("/setup", {
			...owner,
			email: "third@example.test",
			telephone: "08031234569",
		});
		expect(again.status).toBe(400);
		expect((await again.json()).error[0].msg).toBe(
			"This site is already set up"
		);
	});
});

describe("activation and login of the first agent", () => {
	let winner: string;

	it("the PIN is mailed (greeting by name, configured brand) and visible per mailbox", async () => {
		const all = await inbox();
		expect(all.mailboxes).toHaveLength(1);
		winner = all.mailboxes[0].address;
		const mail = (await inbox(winner)).emails[0];
		expect(mail.subject).toBe("Account Verification Link");
		expect(mail.text).toContain("Hey Ada Owner!");
		expect(mail.text).toContain("DataArena");
		expect(mail.text).not.toContain("HonourWorld");
		expect(mail.text).toMatch(/^\d{5}$/m);
	});

	it("activating creates no second wallet (ISS-0020), and mails the generated password", async () => {
		const pin = (await inbox(winner)).emails[0].text.match(/^(\d{5})$/m)![1];
		expect((await post("/user/otp", { otp: "00000" })).status).toBe(404);
		const res = await post("/user/otp", { otp: pin });
		expect(res.status).toBe(200);

		const { default: Wallet } = await import("@/server/models/wallet.model");
		const { default: User } = await import("@/server/models/user.model");
		const agent = await User.findOne({ privilege: "agent" });
		expect(agent?.status).toBe(true);
		expect(agent?.isEmailVerified).toBe(true);
		expect(await Wallet.countDocuments({ user: agent?._id })).toBe(1);
		expect(String(agent?.wallet)).toBe(
			String((await Wallet.findOne({ user: agent?._id }))?._id)
		);

		const mails = (await inbox(winner)).emails;
		expect(mails[0].subject).toBe("Your login details");
		expect(mails[0].text).toContain("Here are your login details");
	});

	it("the old fixed placeholder password no longer works, the generated one does (ISS-0019)", async () => {
		const password = (await inbox(winner)).emails[0].text.match(
			/(@Pass\d+)/
		)![1];
		const bad = await post("/user/login", {
			email: winner,
			password: "@Pass4019",
		});
		expect(bad.status).toBeGreaterThanOrEqual(400);
		const good = await post("/user/login", { email: winner, password });
		expect(good.status).toBe(200);
		expect((await good.json()).token).toBeTruthy();
	});
});
