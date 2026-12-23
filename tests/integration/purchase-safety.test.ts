import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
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
import { dataModel } from "../support/data";

// ISS-0069, ISS-0070 and ISS-0071 end to end: real routes and tokens, a real PostgreSQL database, and a stand-in
// supplier on this machine that answers, refuses, drops the connection or says nothing at all.
vi.stubEnv("ACCESS_TOKEN_SECRET", "it-secret-it-secret-it-secret-0123456789");
vi.stubEnv("AGENT_ACCOUNT_NAME", "DataArena");
vi.stubEnv("PROVIDER_API_NAME", "standin");
vi.stubEnv("PROVIDER_API_KEY", "not-a-real-key");

type Mode = "delivers" | "refuses" | "drops" | "waits" | "disappears";
let mode: Mode = "delivers";
let supplier: Server;
let port = 0;
/** how many purchases the supplier was asked for */
let asked = 0;
/** the answers it is holding back */
let held: ServerResponse[] = [];

const send = (res: ServerResponse, status: number, body: object) => {
	res.writeHead(status, {
		"content-type": "application/json",
		connection: "close",
	});
	res.end(JSON.stringify(body));
};
const delivered = {
	code: 200,
	data: { code: 200, message: "delivered", reference: "SUP-1" },
};
const listen = () =>
	new Promise<void>(resolve => supplier.listen(port, "127.0.0.1", resolve));

let handleApi: (request: Request) => Promise<Response>;
let User: any, Wallet: any, Transaction: any, WalletHistory: any;
let Key: any, UseCase: any, Settings: any;
const models = () => [
	User,
	Wallet,
	Transaction,
	WalletHistory,
	Key,
	UseCase,
	Settings,
];

beforeAll(async () => {
	supplier = createServer((req, res) => {
		req.resume();
		req.on("end", () => {
			if (req.method === "GET") {
				send(res, 200, { data: { available: 1_000_000 } });
				// the next request finds nobody there: the connection is refused
				if (mode === "disappears") supplier.close();
				return;
			}
			asked += 1;
			if (mode === "drops") return void req.socket.destroy();
			if (mode === "waits") return void held.push(res);
			if (mode === "refuses")
				return send(res, 400, {
					code: 300,
					error: [{ msg: "Number not supported", param: "phone" }],
				});
			send(res, 200, delivered);
		});
	});
	await listen();
	port = (supplier.address() as AddressInfo).port;
	vi.stubEnv("PROVIDER_API_ENDPOINT", `http://127.0.0.1:${port}`);

	({ handleApi } = await import("@/server/http/app"));
	User = await dataModel("user");
	Wallet = await dataModel("wallet");
	Transaction = await dataModel("transaction");
	WalletHistory = await dataModel("wallet-history");
	Key = await dataModel("idempotency-key");
	UseCase = await dataModel("use-case");
	Settings = await dataModel("settings");
	for (const m of models()) await m.init();
});
afterAll(async () => {
	held.forEach(res => res.destroy());
	if (supplier.listening) await new Promise(resolve => supplier.close(resolve));
});
beforeEach(async () => {
	mode = "delivers";
	asked = 0;
	held = [];
	if (!supplier.listening) await listen();
	for (const m of models()) await m.deleteMany({});
	await UseCase.create({ airtime: "enable", airtimeMini: 50 });
	await Settings.create({ mtnCommission: 2 });
});

let ip = 0;
let n = 0;
const person = async (overrides: object = {}, available = 1000) => {
	n += 1;
	const user = await User.create({
		firstName: "Buy",
		lastName: `Person${n}`,
		email: `buy${n}@example.test`,
		telephone: `0807700${String(n).padStart(4, "0")}`,
		bvn: `6600${String(n).padStart(7, "0")}`,
		password: "x",
		isEmailVerified: true,
		status: true,
		statusText: "activated",
		privilege: "user",
		referralCode: `BY${n}`,
		...overrides,
	});
	await Wallet.create({ user: user._id, wallet_id: `W-${n}`, available });
	return user;
};
const agent = () => person({ privilege: "agent", isAdmin: true });

const api = async (
	path: string,
	options: { as: any; method?: string; json?: unknown; key?: string }
) => {
	const res = await handleApi(
		new Request(`http://localhost:3100/api/v1${path}`, {
			method: options.method ?? "GET",
			headers: {
				"content-type": "application/json",
				"x-real-ip": `10.8.0.${++ip}`,
				Authorization: jwt.sign(
					{ id: String(options.as._id) },
					process.env.ACCESS_TOKEN_SECRET!
				),
				...(options.key && { "idempotency-key": options.key }),
			},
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
	return {
		status: res.status,
		body,
		replayed: res.headers.get("Idempotency-Replayed") === "true",
	};
};
const buyAirtime = (user: any, key?: string) =>
	api("/airtime/buy", {
		as: user,
		method: "POST",
		key,
		json: { network: "MTN", amount: 300, phone: "08031234567" },
	});

const walletOf = async (user: any) =>
	(await Wallet.findOne({ user: user._id })).toObject();
const onlyTransaction = async () => {
	const all = await Transaction.find({}).lean();
	expect(all).toHaveLength(1);
	return all[0];
};
const histories = (title: "wallet" | "commission") =>
	WalletHistory.countDocuments({ title });

describe("the supplier answers (ISS-0069)", () => {
	it("delivered: charged once, recorded as successful, commission paid", async () => {
		const ada = await person();
		const r = await buyAirtime(ada);

		expect(r.status).toBe(200);
		expect(r.body.msg).toContain("was successful");
		expect(await walletOf(ada)).toMatchObject({
			available: 700,
			commission: 6,
		});
		const transaction = await onlyTransaction();
		expect(transaction).toMatchObject({
			status: true,
			charged: true,
			code: 200,
			reference: "SUP-1",
		});
		expect(transaction.properties.inFlightUntil).toBeUndefined();
		expect(transaction.properties.commissionDue).toBeUndefined();
		expect(await histories("wallet")).toBe(1);
		expect(await histories("commission")).toBe(1);
	});

	it("refused: the money is back and no wallet history is left", async () => {
		mode = "refuses";
		const ada = await person();
		const r = await buyAirtime(ada);

		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe("Number not supported");
		expect((await walletOf(ada)).available).toBe(1000);
		expect(await onlyTransaction()).toMatchObject({
			status: false,
			charged: false,
			statusText: "Number not supported",
		});
		expect(await WalletHistory.countDocuments()).toBe(0);
	});

	it("cannot be reached: the order never left, so the money is back", async () => {
		mode = "disappears";
		const ada = await person();
		const r = await buyAirtime(ada);

		expect(r.status).toBe(400);
		expect(r.body.error[0].msg).toBe(
			"Service currently unavailable, try again later"
		);
		expect(asked).toBe(0);
		expect((await walletOf(ada)).available).toBe(1000);
		expect((await onlyTransaction()).charged).toBe(false);
	});
});

describe("the supplier's answer is lost (ISS-0069)", () => {
	it("keeps the money and the record, and says it is pending", async () => {
		mode = "drops";
		const ada = await person();
		const r = await buyAirtime(ada);

		expect(r.status).toBe(200);
		expect(r.body.msg).toContain("Do not buy it again");
		expect(await walletOf(ada)).toMatchObject({
			available: 700,
			commission: 0,
		});
		const transaction = await onlyTransaction();
		expect(transaction).toMatchObject({
			status: false,
			charged: true,
			code: 400,
			statusText: "pending",
		});
		expect(transaction.properties.inFlightUntil).toBeUndefined();
		expect(await histories("wallet")).toBe(1);
		expect(await histories("commission")).toBe(0);
	});

	it("the agent finds it was not delivered: failing it refunds it", async () => {
		mode = "drops";
		const ada = await person();
		await buyAirtime(ada);
		const { _id } = await onlyTransaction();

		const r = await api(`/transactions/${_id}/mark-fail`, {
			as: await agent(),
			method: "PUT",
		});

		expect(r.status).toBe(200);
		expect(await walletOf(ada)).toMatchObject({
			available: 1000,
			commission: 0,
		});
		expect((await onlyTransaction()).charged).toBe(false);
	});

	it("the agent finds it was delivered: confirming pays the commission once", async () => {
		mode = "drops";
		const ada = await person();
		await buyAirtime(ada);
		const { _id } = await onlyTransaction();
		const admin = await agent();
		const confirm = () =>
			api(`/transactions/${_id}/mark-success`, { as: admin, method: "PUT" });

		expect((await confirm()).status).toBe(200);
		await confirm();

		expect(await walletOf(ada)).toMatchObject({
			available: 700,
			commission: 6,
		});
		expect(await histories("commission")).toBe(1);
		expect((await onlyTransaction()).status).toBe(true);
	});
});

describe("while the supplier has not answered (ISS-0070)", () => {
	it("the debit already has its record, and nobody can settle it", async () => {
		mode = "waits";
		const ada = await person();
		const buying = buyAirtime(ada);
		await vi.waitFor(() => expect(held).toHaveLength(1), { timeout: 10_000 });

		// what would be left behind if the app stopped now
		expect((await walletOf(ada)).available).toBe(700);
		const transaction = await onlyTransaction();
		expect(transaction).toMatchObject({ status: false, charged: true });
		expect(await histories("wallet")).toBe(1);

		const admin = await agent();
		for (const action of ["mark-fail", "mark-success", "mark-delete"]) {
			const r = await api(`/transactions/${transaction._id}/${action}`, {
				as: admin,
				method: "PUT",
			});
			expect([action, r.status]).toEqual([action, 409]);
		}
		expect((await walletOf(ada)).available).toBe(700);

		send(held[0], 200, delivered);
		expect((await buying).body.msg).toContain("was successful");
		expect((await onlyTransaction()).status).toBe(true);
	});
});

describe("the same purchase sent again (ISS-0071)", () => {
	it("with the same key, after it finished: bought once", async () => {
		const ada = await person();
		const first = await buyAirtime(ada, "attempt-0000000001");
		// the answer is recorded after it is sent
		await vi.waitFor(async () =>
			expect((await Key.findOne({}).lean())?.status).toBe("completed")
		);
		const second = await buyAirtime(ada, "attempt-0000000001");

		expect(second.status).toBe(200);
		expect(second.replayed).toBe(true);
		expect(second.body.msg).toBe(first.body.msg);
		expect(asked).toBe(1);
		expect((await walletOf(ada)).available).toBe(700);
		await onlyTransaction();
	});

	it("with the same key, while the first is running: turned away", async () => {
		mode = "waits";
		const ada = await person();
		const first = buyAirtime(ada, "attempt-0000000002");
		await vi.waitFor(() => expect(held).toHaveLength(1), { timeout: 10_000 });

		const second = await buyAirtime(ada, "attempt-0000000002");

		expect(second.status).toBe(409);
		expect(second.body.error[0].param).toBe("idempotency_key");
		send(held[0], 200, delivered);
		await first;
		expect(asked).toBe(1);
		expect((await walletOf(ada)).available).toBe(700);
	});
});
