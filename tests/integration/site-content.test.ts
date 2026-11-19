import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

// ADR 0015, stage 1: the site's own content and switches (FAQs, the contact form, the commission settings and the
// feature switches) are read and changed through repositories. Their handlers sit on the routers, so these tests
// go through the real dispatcher with a signed-in person, against a real MongoDB. Written (and passed) BEFORE the
// move.
const DB = `arena_it_site_content_${process.pid}`;
vi.stubEnv(
	"MONGO_URL",
	`${process.env.IT_MONGO_URL ?? "mongodb://127.0.0.1:27018"}/${DB}`
);
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("AGENT_ACCOUNT_NAME", "DataArena");
vi.stubEnv("MAIL_USER", "inbox@example.test");

const sendMail = vi.fn();
vi.mock("@/server/lib/mailer", async importOriginal => ({
	...(await importOriginal<typeof import("@/server/lib/mailer")>()),
	EmailGmail: (...args: unknown[]) => sendMail(...args),
}));

let handleApi: (request: Request) => Promise<Response>;
let User: any, Faq: any, Contact: any, Settings: any, UseCase: any;
const models = () => [User, Faq, Contact, Settings, UseCase];

beforeAll(async () => {
	({ handleApi } = await import("@/server/http/app"));
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	User = (await import("@/server/models/user.model")).default;
	Faq = (await import("@/server/models/faq.model")).default;
	Contact = (await import("@/server/models/contact.model")).default;
	Settings = (await import("@/server/models/settings.model")).default;
	UseCase = (await import("@/server/models/use-case.model")).default;
	for (const m of models()) await m.init();
});
afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});
beforeEach(async () => {
	for (const m of models()) await m.deleteMany({});
	sendMail.mockReset();
});

let ip = 0;
let n = 0;
const person = (overrides: object = {}) => {
	n += 1;
	return User.create({
		firstName: "Site",
		lastName: `Person${n}`,
		email: `site${n}@example.test`,
		telephone: `0807800${String(n).padStart(4, "0")}`,
		bvn: `2222${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		privilege: "user",
		referralCode: `SC${n}`,
		...overrides,
	});
};
const agent = () => person({ privilege: "agent", isAdmin: true });
const api = async (
	path: string,
	options: { as?: any; method?: string; json?: unknown; test?: boolean } = {}
) => {
	const headers: Record<string, string> = {
		"content-type": "application/json",
		"x-real-ip": `10.8.0.${++ip}`,
	};
	if (options.as)
		headers.Authorization = jwt.sign(
			{ id: String(options.as._id) },
			process.env.ACCESS_TOKEN_SECRET!
		);
	const res = await handleApi(
		new Request(`http://localhost:3100/api/v1${path}`, {
			method: options.method ?? "GET",
			headers,
			body:
				options.json === undefined ? undefined : JSON.stringify(options.json),
		})
	);
	return { status: res.status, body: await res.json().catch(() => null) };
};
const oid = () => String(new mongoose.Types.ObjectId());

describe("FAQs", () => {
	const faq = (extra: object = {}) =>
		Faq.create({ summary: "How?", details: "Like this.", ...extra });

	it("anyone can read them, oldest first as stored", async () => {
		await faq({ summary: "One" });
		await faq({ summary: "Two" });
		const r = await api("/faqs");
		expect(r.status).toBe(200);
		expect(r.body.data.map((f: any) => f.summary)).toEqual(["One", "Two"]);
		// the legacy wording of the answer
		expect(r.body.msg).toBe("Faq deleted successfully");
	});

	it("only an agent adds, changes or removes them", async () => {
		const ada = await person();
		const f = await faq();
		for (const [method, path, json] of [
			["POST", "/faqs", { summary: "s", details: "d" }],
			["PUT", `/faqs?id=${f._id}`, { summary: "s", details: "d" }],
			["DELETE", `/faqs?id=${f._id}`, undefined],
		] as const) {
			const anon = await api(path, { method, json });
			expect(anon.status, `${method} anonymous`).toBe(401);
			const customer = await api(path, { method, json, as: ada });
			expect(customer.status, `${method} customer`).toBe(403);
		}
		expect(await Faq.countDocuments()).toBe(1);
		expect((await Faq.findById(f._id)).summary).toBe("How?");
	});

	it("adds one, answering with it", async () => {
		const boss = await agent();
		const r = await api("/faqs", {
			method: "POST",
			as: boss,
			json: { summary: "  What is it?  ", details: "A thing." },
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Faq added successfully");
		expect(r.body.data).toMatchObject({
			summary: "What is it?",
			details: "A thing.",
		});
		expect(await Faq.countDocuments()).toBe(1);
		const bad = await api("/faqs", {
			method: "POST",
			as: boss,
			json: { summary: "x" },
		});
		expect(bad.status).toBe(400);
		expect(bad.body.error.map((e: any) => e.param)).toEqual(["details"]);
	});

	it("changes one, keeping what is not sent, and refuses an id that is not one or is nobody's", async () => {
		const boss = await agent();
		await faq({ summary: "Decoy", details: "decoy" });
		const f = await faq({ summary: "Old", details: "Old details" });
		const r = await api(`/faqs?id=${f._id}`, {
			method: "PUT",
			as: boss,
			json: { summary: "New", details: "New details" },
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Faq updated successfully");
		expect(r.body.data).toMatchObject({
			summary: "New",
			details: "New details",
		});
		expect((await Faq.findOne({ summary: "Decoy" })).details).toBe("decoy");
		const gone = await api(`/faqs?id=${oid()}`, {
			method: "PUT",
			as: boss,
			json: { summary: "x", details: "y" },
		});
		expect(gone.status).toBe(404);
		expect(gone.body.error[0].msg).toBe("Updated data not found");
		const bad = await api("/faqs?id=nope", {
			method: "PUT",
			as: boss,
			json: { summary: "x", details: "y" },
		});
		expect(bad.status).toBe(400);
	});

	it("removes one, naming it, and only that one", async () => {
		const boss = await agent();
		const keep = await faq({ summary: "Keep" });
		const drop = await faq({ summary: "Drop" });
		const r = await api(`/faqs?id=${drop._id}`, { method: "DELETE", as: boss });
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Drop deleted successfully");
		expect(await Faq.findById(drop._id)).toBeNull();
		expect(await Faq.findById(keep._id)).not.toBeNull();
		const gone = await api(`/faqs?id=${oid()}`, { method: "DELETE", as: boss });
		expect(gone.status).toBe(404);
		expect(gone.body.error[0].msg).toBe("Faq data not found");
	});
});

describe("the contact form", () => {
	const send = (json: object) => api("/feedback", { method: "POST", json });
	const form = {
		fullname: "Ada Obi",
		email: "ada@example.test",
		message: "Hello there",
	};

	it("checks the fields", async () => {
		const r = await send({ fullname: "x" });
		expect(r.status).toBe(400);
		expect(r.body.error.map((e: any) => e.param)).toEqual(["email", "message"]);
		expect(await Contact.countDocuments()).toBe(0);
		expect(sendMail).not.toHaveBeenCalled();
	});

	it("mails the owner, and keeps the message", async () => {
		sendMail.mockResolvedValue(true);
		const r = await send(form);
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe(
			"Thank you for contacting us, we'll get back to you soon!!!"
		);
		expect(sendMail).toHaveBeenCalledTimes(1);
		expect(sendMail.mock.calls[0][0]).toMatchObject({
			type: "feedback",
			email: "inbox@example.test",
			subject: "Mail from Ada Obi through DataArena website",
			message: "Hello there",
			fullname: "Ada Obi",
			Cemail: "ada@example.test",
		});
		const saved = await Contact.find({}).lean();
		expect(saved).toHaveLength(1);
		expect(saved[0]).toMatchObject(form);
		expect(saved[0].slug).toMatch(/^ada-obi/);
	});

	it("a mailing system that fails keeps nothing, and says so", async () => {
		sendMail.mockResolvedValue(false);
		let r = await send(form);
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			msg: "Technical issue with mailing system",
			param: "mail",
		});
		sendMail.mockRejectedValue(new Error("smtp down"));
		r = await send(form);
		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("smtp down");
		expect(await Contact.countDocuments()).toBe(0);
	});

	it("only an agent reads the messages, newest first, paged", async () => {
		const boss = await agent();
		const ada = await person();
		for (let i = 0; i < 3; i++)
			await Contact.create({
				fullname: `Sender ${i}`,
				email: `s${i}@example.test`,
				message: `m${i}`,
				createdAt: new Date(Date.UTC(2024, 0, 10 + i)),
			});
		expect((await api("/feedback")).status).toBe(401);
		expect((await api("/feedback", { as: ada })).status).toBe(403);
		let r = await api("/feedback", { as: boss });
		expect(r.status).toBe(200);
		expect(r.body.data.map((m: any) => m.message)).toEqual(["m2", "m1", "m0"]);
		expect(r.body.paginate).toMatchObject({
			total: 3,
			result: 3,
			page: 1,
			limit: 10,
		});
		r = await api("/feedback?limit=2&page=2", { as: boss });
		expect(r.body.data.map((m: any) => m.message)).toEqual(["m0"]);
		expect(r.body.paginate).toMatchObject({
			total: 3,
			page: 2,
			limit: 2,
			prev: true,
		});
	});
});

describe("the commission settings", () => {
	it("need a signed-in person; the first read makes the default record, once", async () => {
		expect((await api("/settings")).status).toBe(401);
		const ada = await person();
		expect(await Settings.countDocuments()).toBe(0);
		const r = await api("/settings", { as: ada });
		expect(r.status).toBe(200);
		// ISS-0051 (fixed): the very first read answers the defaults it just made
		expect(r.body.data).toMatchObject({
			minimumDeposit: 3000,
			mtnCommission: 2,
		});
		expect(await Settings.countDocuments()).toBe(1);
		const again = await api("/settings", { as: ada });
		expect(again.body.data).toMatchObject({
			minimumDeposit: 3000,
			mtnCommission: 2,
			gloCommission: 3,
			airtelCommission: 2,
			mobile9Commission: 3,
			electricityCommission: 0.5,
			cablesCommission: 0.5,
			educationCommission: 1,
			airtimeToCashCommission: 80,
		});
		expect(await Settings.countDocuments()).toBe(1);
	});

	it("only an agent changes them, keeping what is not sent, and the answer carries the new record", async () => {
		const boss = await agent();
		const ada = await person();
		expect(
			(
				await api("/settings", {
					method: "POST",
					as: ada,
					json: { mtnCommission: 9 },
				})
			).status
		).toBe(403);
		const r = await api("/settings", {
			method: "POST",
			as: boss,
			json: { mtnCommission: 2.5, minimumDeposit: 5000 },
		});
		expect(r.status).toBe(200);
		expect(r.body.msg).toBe("Settings updated");
		expect(r.body.data).toMatchObject({
			mtnCommission: 2.5,
			minimumDeposit: 5000,
			gloCommission: 3,
			educationCommission: 1,
		});
		expect(await Settings.countDocuments()).toBe(1);
		const saved = await Settings.findOne({}).lean();
		expect(saved).toMatchObject({ mtnCommission: 2.5, minimumDeposit: 5000 });
	});

	it("a value of zero is not a change: the old value stays", async () => {
		const boss = await agent();
		await api("/settings", {
			method: "POST",
			as: boss,
			json: { mtnCommission: 4 },
		});
		const r = await api("/settings", {
			method: "POST",
			as: boss,
			json: { mtnCommission: 0 },
		});
		expect(r.body.data.mtnCommission).toBe(4);
	});
});

describe("the feature switches (usecase)", () => {
	it("need a signed-in person; the first read makes the default record, once", async () => {
		expect((await api("/usecase")).status).toBe(401);
		const ada = await person();
		expect(await UseCase.countDocuments()).toBe(0);
		const first = await api("/usecase", { as: ada });
		expect(first.status).toBe(200);
		// ISS-0051 (fixed): the very first read answers the defaults it just made
		expect(first.body.data).toMatchObject({
			registration: "enable",
			airtimeToCashMax: 5000,
		});
		expect(await UseCase.countDocuments()).toBe(1);
		const again = await api("/usecase", { as: ada });
		expect(again.body.data).toMatchObject({
			registration: "enable",
			airtimeToCash: "enable",
			airtimeToCashMax: 5000,
			resellerUpgradeFee: 1000,
			fundWalletFlutterwave: "disable",
		});
		expect(await UseCase.countDocuments()).toBe(1);
	});

	it("only an agent changes them, keeping what is not sent", async () => {
		const boss = await agent();
		const ada = await person();
		expect(
			(
				await api("/usecase", {
					method: "POST",
					as: ada,
					json: { data: "disable" },
				})
			).status
		).toBe(403);
		const r = await api("/usecase", {
			method: "POST",
			as: boss,
			json: { data: "disable", airtimeMax: 9000, mtnSme: "disable" },
		});
		expect(r.status).toBe(200);
		expect(r.body.data).toMatchObject({
			data: "disable",
			airtimeMax: 9000,
			mtnSme: "disable",
			airtime: "enable",
			cables: "enable",
		});
		expect(await UseCase.countDocuments()).toBe(1);
	});

	it("names what was changed when it is the referral or a provider option, and refuses a value it does not know", async () => {
		const boss = await agent();
		let r = await api("/usecase", {
			method: "POST",
			as: boss,
			json: { referralBonus: "disable" },
		});
		expect(r.body.msg).toBe("Usecase Referral bonus updated");
		r = await api("/usecase", {
			method: "POST",
			as: boss,
			json: { referralBonus: "maybe" },
		});
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			msg: "Request type not valid",
			param: "referralBonus",
			suggestions: ["disable", "enable"],
		});
		r = await api("/usecase", {
			method: "POST",
			as: boss,
			json: { referralBonusFixed: "weird" },
		});
		expect(r.body.error[0].suggestions).toEqual(["fixed", "percentage"]);
		r = await api("/usecase", {
			method: "POST",
			as: boss,
			json: { resellerUpgradeFee: -5 },
		});
		expect(r.status).toBe(400);
		expect(r.body.error[0]).toMatchObject({
			msg: "Invalid amount, kindly double check",
			param: "resellerUpgradeFee",
		});
		expect((await UseCase.findOne({})).resellerUpgradeFee).toBe(1000);
	});
});

describe("the first-run setup lock", () => {
	it("is given to exactly one caller at a time, and can be given again once it is released", async () => {
		const { setupLockRepository } =
			await import("@/server/repositories/setup-lock.repository");
		const id = "contract-test-lock";
		expect(await setupLockRepository.claim(id)).toBe(true);
		expect(await setupLockRepository.claim(id)).toBe(false);
		await setupLockRepository.release(id);
		expect(await setupLockRepository.claim(id)).toBe(true);
		const racers = await Promise.all(
			["race-lock", "race-lock", "race-lock"].map(lock =>
				setupLockRepository.claim(lock)
			)
		);
		expect(racers.filter(Boolean)).toHaveLength(1);
		await setupLockRepository.release(id);
		await setupLockRepository.release("race-lock");
	});
});
