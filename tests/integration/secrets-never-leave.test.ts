import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

// ISS-0050: the airtime conversion list sent every person's whole user record (password hash, BVN, ...). These
// tests walk the API the way a customer and an agent use it, against a real MongoDB, with people who hold real
// secrets (a bcrypt password hash, a BVN, an e-mail code, a transaction PIN hash, a saved card's CVV and an API
// key) and assert that NOTHING any endpoint answers contains one of them, wherever a user record is read,
// populated or echoed. A new populate that forgets its field list, or a new endpoint that answers with a user
// document, fails here.
const DB = `arena_it_secrets_${process.pid}`;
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
let User: any,
	Wallet: any,
	Transaction: any,
	WalletHistory: any,
	PendingHistory: any,
	Notification: any,
	Referral: any,
	Bonus: any,
	BecomeAgent: any,
	Conversion: any,
	ManualBank: any,
	ApiKey: any,
	Card: any,
	UseCase: any;
const models = () => [
	User,
	Wallet,
	Transaction,
	WalletHistory,
	PendingHistory,
	Notification,
	Referral,
	Bonus,
	BecomeAgent,
	Conversion,
	ManualBank,
	ApiKey,
	Card,
	UseCase,
];

beforeAll(async () => {
	({ handleApi } = await import("@/server/http/app"));
	const { default: connectDB } = await import("@/server/lib/db");
	await connectDB();
	User = (await import("@/server/models/user.model")).default;
	Wallet = (await import("@/server/models/wallet.model")).default;
	Transaction = (await import("@/server/models/transaction.model")).default;
	WalletHistory = (await import("@/server/models/wallet-history.model"))
		.default;
	PendingHistory = (await import("@/server/models/pending-history.model"))
		.default;
	Notification = (await import("@/server/models/notification.model")).default;
	Referral = (await import("@/server/models/referral.model")).default;
	Bonus = (await import("@/server/models/bonus.model")).default;
	BecomeAgent = (await import("@/server/models/become-agent.model")).default;
	Conversion = (await import("@/server/models/airtime-converter.model"))
		.default;
	ManualBank = (await import("@/server/models/manual-account.model")).default;
	ApiKey = (await import("@/server/models/apikey.model")).default;
	Card = (await import("@/server/models/card.model")).default;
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
	const { client } = await import("@/server/lib/cache");
	client.flushAll();
});

let ip = 0;
let n = 0;
// a real hash of a real password: what the database holds for every person
const PASSWORD_HASH = bcrypt.hashSync("Sup3r#Secret-pass", 4);
const PIN_HASH = bcrypt.hashSync("4821", 4);

interface Secrets {
	passwordHash: string;
	bvn: string;
	code: string;
	pinHash: string;
	cvv: string;
	liveKey: string;
	testKey: string;
}
const secretsOf: Record<string, Secrets> = {};

const person = async (overrides: object = {}) => {
	n += 1;
	const bvn = `2200${String(n).padStart(7, "0")}`;
	const code = `OTP-SECRET-${n}`;
	const user = await User.create({
		firstName: "Leak",
		lastName: `Person${n}`,
		email: `leak${n}@example.test`,
		telephone: `0807900${String(n).padStart(4, "0")}`,
		bvn,
		password: PASSWORD_HASH,
		token: code,
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `LK${n}`,
		...overrides,
	});
	const wallet = await Wallet.create({
		user: user._id,
		wallet_id: `W${n}${String(Date.now()).slice(-8)}`,
		wallet_pin: PIN_HASH,
		available: 5000,
	});
	await User.updateOne({ _id: user._id }, { wallet: wallet._id });
	const cvv = `CVV-SECRET-${n}`;
	await Card.create({
		user: user._id,
		card_number: "5399********1234",
		card_expiry: "12/30",
		card_cvv: cvv,
	});
	const liveKey = `sk_live_LIVEKEY${n}abcdefghij`;
	const testKey = `sk_test_TESTKEY${n}abcdefghij`;
	await ApiKey.create({ user: user._id, live_key: liveKey, test_key: testKey });
	secretsOf[String(user._id)] = {
		passwordHash: PASSWORD_HASH,
		bvn,
		code,
		pinHash: PIN_HASH,
		cvv,
		liveKey,
		testKey,
	};
	return user;
};
const agent = () => person({ privilege: "agent", isAdmin: true });

const api = async (
	path: string,
	options: { as?: any; method?: string; json?: unknown } = {}
) => {
	const headers: Record<string, string> = {
		"content-type": "application/json",
		"x-real-ip": `10.9.0.${++ip}`,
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
	const text = await res.text();
	let body: any = null;
	try {
		body = JSON.parse(text);
	} catch {
		/* not JSON */
	}
	return { status: res.status, text, body };
};

/**
 * Nothing secret in an answer: no password hash (or any bcrypt hash: the PIN hash is one), no `password` key, no
 * BVN, no e-mail code, no saved card CVV. Every person's secrets are checked in every answer, not only the
 * caller's own: that is the leak.
 */
const expectNoSecrets = (text: string, label: string) => {
	expect(text, `${label}: a bcrypt hash`).not.toMatch(/\$2[aby]\$\d\d\$/);
	expect(text, `${label}: a password key`).not.toMatch(/"password"\s*:/);
	for (const s of Object.values(secretsOf)) {
		for (const [name, value] of Object.entries(s))
			expect(text, `${label}: ${name}`).not.toContain(value);
	}
};

describe("what each answer says about the people in it", () => {
	const seed = async () => {
		const boss = await agent();
		const ada = await person();
		const bo = await person();
		const t = await Transaction.create({
			user: ada._id,
			reference: "ref-leak-1",
			item_id: "ITEM-LEAK-1",
			description: "data",
			amount: 100,
			type: "data",
			status: true,
			code: 200,
			domain: "live",
			properties: { resData: { code: 200 } },
		});
		await Transaction.create({
			user: bo._id,
			reference: "ref-leak-2",
			item_id: "ITEM-LEAK-2",
			description: "airtime",
			amount: 50,
			type: "airtime",
			status: false,
			charged: false,
			code: 400,
			domain: "live",
			properties: { resData: { code: 400 } },
		});
		await WalletHistory.create({
			user: ada._id,
			domain: "live",
			type: "credit",
			title: "wallet",
			amount: 10,
			case: "manual",
			transaction: t._id,
		});
		await WalletHistory.create({
			user: bo._id,
			domain: "live",
			type: "debit",
			title: "purchase",
			amount: 10,
			transaction: t._id,
		});
		await PendingHistory.create({
			user: ada._id,
			type: "transfer",
			provider: "manual",
			amount: 100,
			data: { sender: "Ada" },
		});
		await Notification.create({
			user: boss._id,
			recipients: [ada._id, bo._id],
			message: "hello",
			isRead: [],
		});
		await Notification.create({
			user: ada._id,
			recipients: [boss._id],
			message: "help",
			fromAdmin: false,
		});
		await Referral.create({ user: bo._id, referee: ada._id });
		await Bonus.create({
			user: boss._id,
			recipients: [ada._id],
			title: "welcome",
			amount: 100,
		});
		await BecomeAgent.create({
			user: ada._id,
			businessName: "Ada Ltd",
			stateOfResidence: "Lagos",
			privilege: "reseller",
		});
		const conversion = await Conversion.create({
			user: ada._id,
			reference: "ref-conv-1",
			item_id: "ITEM|1|conv",
			network: "MTN",
			amount: 1000,
			returnAmount: 800,
		});
		await Conversion.create({
			user: bo._id,
			reference: "ref-conv-2",
			item_id: "ITEM|2|conv",
			network: "MTN",
			amount: 1000,
			returnAmount: 800,
		});
		await ManualBank.create({
			user: boss._id,
			account_number: "0123456789",
			account_name: "Owner",
			bank_name: "Bank",
			bank_code: "044",
		});
		await UseCase.create({});
		return { boss, ada, bo, conversion };
	};

	it("a customer's own screens", async () => {
		const { ada } = await seed();
		const probes: [string, string][] = [
			["/user/register", "profile"],
			["/transactions?type=all", "transactions"],
			["/transactions?type=data", "transactions of a type"],
			["/wallet?type=all", "wallet history"],
			["/wallet/manage-wallet-balance", "balance"],
			["/wallet/manage-wallet", "wallet"],
			["/wallet/manage-card", "saved cards"],
			["/airtime/converter", "conversion history"],
			["/airtime/converter-number", "conversion numbers"],
			["/notification?type=incoming", "incoming notifications"],
			["/notification?type=outgoing", "outgoing notifications"],
			["/keys", "api keys (their own: the keys are the one thing shown)"],
			["/user/manage-referral", "referrals"],
		];
		for (const [path, label] of probes) {
			const r = await api(path, { as: ada });
			expect(r.status, `${path} answered ${r.status}`).toBe(200);
			if (path === "/keys") {
				// a person sees their OWN keys; no password, hash, BVN or code
				const { liveKey, testKey, ...rest } = secretsOf[String(ada._id)];
				expect(r.text).toContain(liveKey);
				expect(r.text).toContain(testKey);
				expect(r.text).not.toMatch(/"password"\s*:/);
				for (const [k, v] of Object.entries(rest))
					expect(r.text, `${label}: ${k}`).not.toContain(v);
				continue;
			}
			expectNoSecrets(r.text, label);
		}
	});

	it("an agent's screens: every customer's lists, details and the changes an agent makes", async () => {
		const { boss, ada, conversion } = await seed();
		const probes: [string, string][] = [
			["/user/manage-users", "customers"],
			["/user/manage-users/all-users", "all customers"],
			[`/user/manage-users/${ada._id}?type=purchase`, "a customer's purchases"],
			[`/user/manage-users/${ada._id}?type=wallet`, "a customer's wallet"],
			["/user/manage-referral?allCases=1", "all referrals"],
			["/user/manage-manual-bank", "manual banks"],
			["/transactions?type=all", "all transactions"],
			["/transactions?type=data", "data transactions"],
			["/transactions/data", "data transactions (agent)"],
			["/wallet?type=all", "all wallet history"],
			["/wallet/manual-funding", "manual fundings"],
			["/wallet/manage-pending-history?type=transfer", "pending fundings"],
			["/wallet/manage-bonus", "bonuses"],
			["/airtime/converter", "every conversion"],
			["/upgrade", "upgrade requests"],
			[`/notification/${ada._id}`, "a customer's notifications"],
			["/notification?type=incoming", "incoming notifications"],
			["/notification?type=outgoing", "outgoing notifications"],
		];
		for (const [path, label] of probes) {
			const r = await api(path, { as: boss });
			expect(r.status, `${path} answered ${r.status}: ${r.text}`).toBe(200);
			expectNoSecrets(r.text, label);
		}

		// the changes an agent makes answer with the record: none of them may carry a secret
		let r = await api(`/user/manage-users/${ada._id}?type=suspend`, {
			as: boss,
			method: "POST",
		});
		expect(r.status).toBe(200);
		expectNoSecrets(r.text, "suspend");
		r = await api(`/user/manage-users/${ada._id}?type=reseller`, {
			as: boss,
			method: "PUT",
		});
		expect(r.status).toBe(200);
		expect(r.body.data.privilege).toBe("reseller");
		expectNoSecrets(r.text, "switch privilege");
		r = await api(`/user/manage-users/${ada._id}?type=details`, {
			as: boss,
			method: "PATCH",
			json: { telephone: "08099990000" },
		});
		expect(r.status).toBe(200);
		expectNoSecrets(r.text, "reset details");
		r = await api(`/airtime/converter/${conversion._id}`, {
			as: boss,
			method: "POST",
			json: { reason: "no airtime received" },
		});
		expect(r.status).toBe(200);
		expect(r.body.data.user.firstName).toBe("Leak");
		expectNoSecrets(r.text, "decline a conversion");
		const second = await Conversion.findOne({ reference: "ref-conv-2" });
		r = await api(`/airtime/converter/${second._id}`, {
			as: boss,
			method: "PUT",
		});
		expect(r.status, r.text).toBe(200);
		expect(r.body.data.user.firstName).toBe("Leak");
		expectNoSecrets(r.text, "complete a conversion");
		expect(Object.keys(r.body.data.user).sort()).toEqual(
			["_id", "email", "firstName", "lastName", "telephone"].sort()
		);
	});

	it("the person who asked for an airtime conversion is shown by name, e-mail and telephone only (ISS-0050)", async () => {
		const { boss, ada } = await seed();
		for (const who of [boss, ada]) {
			const r = await api("/airtime/converter", { as: who });
			expect(r.status).toBe(200);
			for (const c of r.body.data) {
				expect(Object.keys(c.user).sort()).toEqual(
					["_id", "email", "firstName", "lastName", "telephone"].sort()
				);
			}
		}
	});
});

describe("the net under the queries: a user or wallet record is never serialised with its secrets", () => {
	it("a user's JSON has no password, e-mail code or BVN, while the document itself still holds them", async () => {
		const ada = await person();
		const found = await User.findById(ada._id);
		const json = JSON.parse(JSON.stringify(found));
		expect(json.password).toBeUndefined();
		expect(json.token).toBeUndefined();
		expect(json.bvn).toBeUndefined();
		expect(json.email).toBe(ada.email);
		// the sign-in code reads the document, not its JSON
		expect(await bcrypt.compare("Sup3r#Secret-pass", found.password)).toBe(
			true
		);
		expect(found.token).toBe(secretsOf[String(ada._id)].code);
		// and a list of them, however it was populated
		const populated = await Wallet.findOne({ user: ada._id }).populate("user");
		expect(JSON.stringify(populated)).not.toMatch(/\$2[aby]\$/);
		expect(JSON.stringify(populated)).not.toContain(
			secretsOf[String(ada._id)].bvn
		);
	});

	it("a wallet's JSON says only whether a PIN is set, and a card's has no CVV", async () => {
		const ada = await person();
		const wallet = await Wallet.findOne({ user: ada._id });
		const json = JSON.parse(JSON.stringify(wallet));
		expect(json.wallet_pin).toBe(true);
		expect(await bcrypt.compare("4821", wallet.wallet_pin)).toBe(true);
		const card = await Card.findOne({ user: ada._id });
		expect(JSON.parse(JSON.stringify(card)).card_cvv).toBeUndefined();
		expect(card.card_cvv).toBe(secretsOf[String(ada._id)].cvv);
		// no PIN set: false
		await Wallet.updateOne({ _id: wallet._id }, { wallet_pin: "" });
		expect(
			JSON.parse(JSON.stringify(await Wallet.findById(wallet._id))).wallet_pin
		).toBe(false);
	});

	it("an agent's customer list carries each customer's wallet without the PIN hash", async () => {
		const boss = await agent();
		const ada = await person();
		const r = await api("/user/manage-users", { as: boss });
		expect(r.status).toBe(200);
		const row = r.body.data.find((u: any) => u.email === ada.email);
		expect(row.wallet.wallet_id).toBeTruthy();
		expect(row.wallet.wallet_pin).toBe(true);
		expect(row.password).toBeUndefined();
		expect(row.bvn).toBeUndefined();
	});
});
