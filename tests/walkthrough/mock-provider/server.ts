import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";

/**
 * A stand-in for the upstream VTU provider (PROVIDER_API_ENDPOINT / HONOURWORLD_API_ENDPOINT) so the product
 * pages and purchases can be shown without a real provider account. It is part of the ENVIRONMENT, like the
 * database: the app talks to it exactly as it would talk to the real one. Deterministic, no state beyond
 * counters, and every call is logged as evidence. Anything it does not know answers 404 and says so.
 *
 *   pnpm exec tsx tests/walkthrough/mock-provider/server.ts   (PORT, PROVIDER_API_KEY, MOCK_LOG)
 */
const PORT = Number(process.env.PORT ?? 4010);
const KEY = process.env.PROVIDER_API_KEY ?? "wt-provider-key";
const LOG = process.env.MOCK_LOG;
if (LOG) fs.mkdirSync(path.dirname(LOG), { recursive: true });

let uploads = 0;
// a 1x1 transparent PNG
const PIXEL = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
	"base64"
);
const NETWORKS = ["MTN", "GLO", "AIRTEL", "9MOBILE"];
const NETWORK_ITEMS = NETWORKS.map(name => ({
	name,
	image: { url: "/Images/logo.png", name: `${name.toLowerCase()} logo` },
}));
// The provider's plan shape (what the agent's "Main Data List" groups on): `name` is `<NETWORK>_<TYPE>`.
const TYPES: Record<string, string[]> = {
	MTN: ["SME", "DG", "CG"],
	GLO: ["SME", "CG"],
	AIRTEL: ["SME", "CG"],
	"9MOBILE": ["SME"],
};
let planId = 0;
const DATA = NETWORKS.flatMap(network =>
	TYPES[network].flatMap(type =>
		[
			["500MB", 130, "30 days"],
			["1GB", 260, "30 days"],
			["2GB", 520, "30 days"],
		].map(([allowance, price, validity]) => ({
			name: `${network}_${type}`,
			network,
			planId: ++planId,
			price,
			validity,
			allowance,
			status: true,
		}))
	)
);

const CABLES = [
	["dstv", "DStv Padi", 2950],
	["dstv", "DStv Yanga", 4200],
	["dstv", "DStv Confam", 7400],
	["gotv", "GOtv Smallie", 1575],
	["gotv", "GOtv Jolli", 3300],
	["startimes", "Startimes Nova", 1900],
	["startimes", "Startimes Basic", 3700],
].map(([cable, name, price], i) => ({
	cable,
	cableName: cable,
	planId: i + 1,
	plan: name,
	name,
	price,
	validity: "30 days",
	status: true,
}));
// What the app's cable purchase reads: packages grouped by lower-case cable name, each with a `code` and a `name`
// (it finds the plan by both) and a `price`.
const CABLE_PACKAGES: Record<string, unknown[]> = {};
for (const c of CABLES)
	(CABLE_PACKAGES[c.cable as string] ??= []).push({
		code: `${String(c.cable).toUpperCase()}-${c.planId}`,
		name: c.name,
		package: c.name,
		price: c.price,
		validity: c.validity,
	});

const DISCOS = [
	"ikeja-electric",
	"eko-electric",
	"abuja-electric",
	"ibadan-electric",
	"kano-electric",
].map((disco, i) => ({
	disco,
	name: disco,
	fullname: disco
		.split("-")
		.map(w => w[0].toUpperCase() + w.slice(1))
		.join(" "),
	planId: i + 1,
	status: true,
	id: i + 1,
}));
const EDUCATION = [
	["waec", "WAEC Result Checker", 3500],
	["neco", "NECO Result Token", 1200],
	["nabteb", "NABTEB Result Checker", 900],
	["jamb", "JAMB Pin", 4700],
].map(([type, name, price], i) => ({
	type,
	name,
	price,
	planId: i + 1,
	status: true,
}));

let counter = 1000;
const ref = () => `MOCK-${Date.now().toString(36).toUpperCase()}-${++counter}`;
const ok = (data: unknown, msg = "Successful") => ({
	status: "Okay",
	msg,
	message: msg,
	data,
});

/** An answer the provider gives with HTTP 400, carrying the provider's own `code` (what the app records on the transaction). */
class Refuse {
	constructor(
		readonly code: number,
		readonly msg: string
	) {}
}

// Numbers that make the provider answer differently, so the agent's tools for pending and failed purchases have
// something to work on (everything else succeeds):
//   08000000400, 08000000402  accepted but still pending   (HTTP 200, code 400)
//   08000000300, 08000000302  refused                      (HTTP 400, code 300)
//   08000000401, 08000000403  refused, but "retry later"   (HTTP 400, code 400)
const PENDING = ["08000000400", "08000000402"];
const REFUSED = ["08000000300", "08000000302"];
const RETRY_LATER = ["08000000401", "08000000403"];
const phoneOf = (b: any) => String(b?.phone ?? b?.telephone ?? "");

type Handler = (body: any, query: URLSearchParams) => unknown;
// Paystack's two bank calls, served under /paystack (PAYSTACK_API_ENDPOINT points here) so no call leaves the machine.
const BANKS = [
	["Access Bank", "044"],
	["Guaranty Trust Bank", "058"],
	["Zenith Bank", "057"],
	["First Bank of Nigeria", "011"],
	["United Bank For Africa", "033"],
];
const paystack = (data: unknown, message: string) => ({
	status: true,
	message,
	data,
});

const routes: Record<string, Handler> = {
	"GET /paystack/bank": () =>
		paystack(
			BANKS.map(([name, code], i) => ({
				id: i + 1,
				name,
				code,
				currency: "NGN",
			})),
			"Banks retrieved"
		),
	"GET /paystack/bank/resolve": (_b, q) =>
		paystack(
			{
				account_number: q.get("account_number"),
				account_name: "TUNDE BELLO",
				bank_id: Number(q.get("bank_code")),
			},
			"Account number resolved"
		),
	"GET /network": () =>
		ok(
			NETWORKS.map((name, i) => ({
				id: i + 1,
				name,
				network: name,
				status: true,
			}))
		),
	"GET /direct/network": () =>
		ok(
			NETWORKS.map((name, i) => ({
				id: i + 1,
				name,
				network: name,
				status: true,
			}))
		),
	"GET /data": () => ok(DATA),
	"GET /direct/data": () => ok(DATA),
	"GET /cables/types": () =>
		ok(
			["dstv", "gotv", "startimes"].map((name, i) => ({
				id: i + 1,
				name,
				cable: name,
			}))
		),
	"GET /direct/cables-types": () =>
		ok(
			["dstv", "gotv", "startimes"].map((name, i) => ({
				id: i + 1,
				name,
				cable: name,
			}))
		),
	"GET /cables": () => ok(CABLE_PACKAGES),
	"GET /direct/cables-packages": () => ok(CABLE_PACKAGES),
	"GET /electricity": () => ok(DISCOS),
	"GET /direct/electricity": () => ok(DISCOS),
	"GET /education": () => ok(EDUCATION),
	"GET /direct/education": () => ok(EDUCATION),
	"GET /wallet/manage-wallet-balance": () =>
		ok({ balance: 5_000_000, wallet_balance: 5_000_000 }),

	// the agent-side catalogue endpoints (HONOURWORLD_API_ENDPOINT)
	// what the agent's "add transaction" checks against, in the shapes the provider answers with: the networks as
	// one comma-separated `message`, and bare lists for the data plans, the cable packages (one list per cable,
	// each item with a `code`, `name` and `price`) and the discos (plain names)
	"GET /get/networks": () => ({
		...ok(NETWORKS.map((name, i) => ({ id: i + 1, name, network: name }))),
		message: NETWORKS.join(","),
	}),
	"GET /get/data/plans": () => DATA,
	"GET /fetch/packages": () => Object.values(CABLE_PACKAGES),
	"GET /disco/types": () => DISCOS.map(d => d.disco),

	"POST /data/buy": b =>
		ok(
			{
				reference: ref(),
				status: "success",
				network: b?.network,
				phone: b?.phone ?? b?.telephone,
			},
			"Data purchase successful"
		),
	"POST /airtime/buy": b => {
		const phone = phoneOf(b);
		if (REFUSED.includes(phone))
			return new Refuse(300, "Network unavailable, purchase refused");
		if (RETRY_LATER.includes(phone))
			return new Refuse(400, "Provider busy, retry later");
		if (PENDING.includes(phone))
			return {
				...ok(
					{
						code: 400,
						reference: ref(),
						status: "pending",
						amount: b?.amount,
						phone,
					},
					"Airtime purchase pending"
				),
				code: 400,
			};
		return ok(
			{
				reference: ref(),
				status: "success",
				amount: b?.amount,
				phone,
			},
			"Airtime purchase successful"
		);
	},
	"POST /airtime_pin/buy": b =>
		ok(
			{
				reference: ref(),
				status: "success",
				pins: [{ pin: "1234-5678-9012", serial: "SN0001" }],
				amount: b?.amount,
			},
			"Airtime pin purchase successful"
		),
	"POST /cables/validate": b =>
		ok(
			{
				name: "ADA OBI",
				customerName: "ADA OBI",
				smartcard: b?.smartCardNumber ?? b?.iuc ?? b?.number,
				status: "active",
			},
			"Smartcard validated"
		),
	"POST /cables/buy": () =>
		ok(
			{ reference: ref(), status: "success" },
			"Cable subscription successful"
		),
	"POST /electricity/validate": b =>
		ok(
			{
				name: "ADA OBI",
				customerName: "ADA OBI",
				address: "12 Marina, Lagos",
				meter: b?.meterNumber ?? b?.meter,
				meterNumber: b?.meterNumber ?? b?.meter,
			},
			"Meter validated"
		),
	"POST /electricity/buy": b =>
		ok(
			{
				reference: ref(),
				status: "success",
				token: "4821-9937-2058-7716-3340",
				units: "24.5kWh",
				amount: b?.amount,
			},
			"Electricity purchase successful"
		),
	"POST /education/validate": () =>
		ok(
			{
				content: { Customer_Name: "TUNDE BELLO", Address: "12 Marina, Lagos" },
			},
			"Validated"
		),
	"POST /education/buy": () =>
		ok(
			{
				reference: ref(),
				status: "success",
				pin: "WRN-48215-99372",
				serial: "SN-77162",
			},
			"Education pin purchase successful"
		),
};

const handler = (req: http.IncomingMessage, res: http.ServerResponse) => {
	const chunks: Buffer[] = [];
	req.on("data", c => chunks.push(c));
	req.on("end", () => {
		const url = new URL(req.url ?? "/", "http://mock");
		const route =
			url.pathname.replace(/^\/api\/v\d+/, "").replace(/\/$/, "") || "/";
		const key = `${req.method} ${route}`;
		let body: any = undefined;
		try {
			body = chunks.length
				? JSON.parse(Buffer.concat(chunks).toString("utf8"))
				: undefined;
		} catch {
			/* not JSON */
		}
		const authorised = req.headers.authorization === `Bearer ${KEY}`;
		let status = 200;
		let payload: unknown;
		// A stand-in for image storage (Cloudinary): the app's upload and delete calls answer here, and the
		// pictures it hands back are served from /files, so the pages that show them have something to load.
		if (url.pathname.startsWith("/files/")) {
			res.writeHead(200, { "content-type": "image/png" });
			res.end(PIXEL);
			if (LOG)
				fs.appendFileSync(
					LOG,
					`${new Date().toISOString()} GET ${url.pathname} -> 200\n`
				);
			return;
		}
		if (url.pathname.startsWith("/v1_1/")) {
			const destroy = url.pathname.endsWith("/destroy");
			const id = `wt-${++uploads}`;
			payload = destroy
				? { result: "ok" }
				: {
						public_id: id,
						secure_url: `http://127.0.0.1:${process.env.PORT ?? 4010}/files/${id}.png`,
						resource_type: "image",
						format: "png",
					};
			if (LOG)
				fs.appendFileSync(
					LOG,
					`${new Date().toISOString()} ${req.method} ${url.pathname} -> 200\n`
				);
			res.writeHead(200, { "content-type": "application/json" });
			res.end(JSON.stringify(payload));
			return;
		}
		if (url.pathname === "/health") payload = { ok: true };
		else if (!authorised) {
			status = 401;
			payload = {
				status: "Fail",
				message: "Unauthorised: bad provider key",
				error: [{ msg: "Unauthorised", param: "provider" }],
			};
		} else if (routes[key]) {
			payload = routes[key](body, url.searchParams);
			if (payload instanceof Refuse) {
				status = 400;
				payload = {
					status: "Fail",
					code: payload.code,
					message: payload.msg,
					reference: ref(),
					error: [{ msg: payload.msg, param: "provider" }],
				};
			}
		} else {
			status = 404;
			payload = {
				status: "Fail",
				message: `mock provider: ${key} is not implemented`,
				error: [
					{
						msg: `mock provider: ${key} is not implemented`,
						param: "provider",
					},
				],
			};
		}
		if (LOG)
			fs.appendFileSync(
				LOG,
				`${new Date().toISOString()} ${key} -> ${status}${body ? " " + JSON.stringify(body).slice(0, 200) : ""}\n`
			);
		res.writeHead(status, { "content-type": "application/json" });
		res.end(JSON.stringify(payload));
	});
};

const server = http.createServer(handler);
// Node closes an idle connection after 5 s by default, and the app's HTTP client reuses idle connections for
// about the same time: a request sent at the moment the stand-in closes one fails with "socket hang up" (it
// failed the electricity purchase in the walkthrough). Keep idle connections open longer than the client does.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.listen(PORT, "127.0.0.1", () =>
	console.log(`mock provider on http://127.0.0.1:${PORT}`)
);

// Cloudinary's SDK only speaks HTTPS: the same stand-in listens on a second port with a throwaway certificate
// (the app is told to trust that one certificate, nothing else).
const { MOCK_TLS_KEY, MOCK_TLS_CERT, MOCK_TLS_PORT } = process.env;
if (MOCK_TLS_KEY && MOCK_TLS_CERT && MOCK_TLS_PORT) {
	const tlsServer = https.createServer(
		{
			key: fs.readFileSync(MOCK_TLS_KEY),
			cert: fs.readFileSync(MOCK_TLS_CERT),
		},
		handler
	);
	tlsServer.keepAliveTimeout = 65_000;
	tlsServer.headersTimeout = 66_000;
	tlsServer.listen(Number(MOCK_TLS_PORT), "127.0.0.1", () =>
		console.log(`mock provider (TLS) on https://127.0.0.1:${MOCK_TLS_PORT}`)
	);
}
