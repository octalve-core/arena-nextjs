#!/usr/bin/env node
// pnpm walkthrough [--fast] [--skip-build] [--keep-up] [--up] [--postgres]
//
// Runs the full walkthrough from a FRESH, EMPTY database against a PRODUCTION build:
//   1. Mongo up (docker) and the walkthrough database dropped
//   2. production build with the walkthrough environment (dev inbox on, mock provider configured)
//   3. mock VTU provider + `next start`
//   4. ONE uninterrupted Playwright run (playwright.walkthrough.config.ts)
//   5. green  -> scripts/walkthrough-report.mjs writes out/walkthrough/ (video, PDF, findings, timeline, screenshots)
//      failed -> everything is kept in out/walkthrough/_evidence/<timestamp>/ and no deliverable is written
//
//   --skip-build  reuse the last production build (only when no source changed)
//   --up          development: (re)build, start the mock provider and the app and leave them running with the data
//                 that is already in the database; no reset, no run. For writing one chapter at a time with
//                 `pnpm walkthrough:scratch`. NEVER used for the final run.
//   --postgres    the core records (people, wallets, money, notifications, ...) live in PostgreSQL
//                 (DATA_STORE_CORE=postgres, ADR 0015 stage 3.4): a database of its own, dropped and migrated first
//   --fast        iteration loop: keep the servers up between runs and empty the collections instead of dropping the
//                 database (indexes survive). NEVER used for the final run.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const args = new Set(process.argv.slice(2));
if (args.has("--up")) args.add("--keep-up");
const out = path.join(root, "out/walkthrough");
const APP_PORT = 3300;
const MOCK_PORT = 4010;
const MOCK_TLS_PORT = 4011; // the same stand-in over HTTPS, for Cloudinary's SDK
const CERTS = path.join(
	path.resolve(import.meta.dirname, ".."),
	"out/walkthrough/_certs"
);
const DB = "data-arena_walkthrough";
const POSTGRES = args.has("--postgres") || process.env.WT_CORE === "postgres";
const PG_DB = "data_arena_walkthrough";
const PG_PORT = process.env.ARENA_PG_PORT?.trim() || "5433";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");

export const env = {
	...process.env,
	APP_ENV: "development", // dev tools on: the e-mail inbox widget (never set in production)
	NEXT_PUBLIC_AGENT_NAME: "DataArena",
	NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${APP_PORT}`,
	AGENT_ACCOUNT_NAME: "DataArena",
	SETUP_TOKEN: "walkthrough-setup-token-2026",
	ACCESS_TOKEN_SECRET:
		"walkthrough-only-secret-0123456789abcdef-never-production",
	MONGO_URL: `mongodb://127.0.0.1:27018/${DB}`,
	...(POSTGRES
		? {
				DATA_STORE_CORE: "postgres",
				DATABASE_URL: `postgresql://arena:arena@127.0.0.1:${PG_PORT}/${PG_DB}`,
				DATABASE_URL_POOLED: "", // never a hosted address for a walkthrough
			}
		: { DATA_STORE_CORE: "mongo" }),
	PORT: String(APP_PORT),
	BACKEND_ENDPOINT: `http://127.0.0.1:${APP_PORT}`,
	DASHBOARD_ENDPOINT: `http://127.0.0.1:${APP_PORT}`,
	PROVIDER_API_NAME: "honourworld",
	PROVIDER_API_KEY: "wt-provider-key",
	PROVIDER_API_ENDPOINT: `http://127.0.0.1:${MOCK_PORT}`,
	HONOURWORLD_API_KEY: "wt-provider-key",
	HONOURWORLD_API_ENDPOINT: `http://127.0.0.1:${MOCK_PORT}`,
	// Paystack (bank list and account lookup) is stood in for by the same mock: nothing leaves the machine
	PAYSTACK_API_ENDPOINT: `http://127.0.0.1:${MOCK_PORT}/paystack`,
	TEMP_PAYSTACK_KEY: "wt-provider-key", // only the bank lookups read this one
	// Image storage (Cloudinary) is stood in for by the same mock: uploads and deletes answer there
	CLOUDINARY_NAME: "walkthrough",
	CLOUDINARY_KEY: "wt-key",
	CLOUDINARY_SECRET: "wt-secret",
	CLOUDINARY_UPLOAD_PREFIX: `https://127.0.0.1:${MOCK_TLS_PORT}`,
	// the app trusts the stand-in's throwaway certificate and nothing else
	NODE_EXTRA_CA_CERTS: path.join(CERTS, "cert.pem"),
	// the site's own mailbox (contact-form mail goes here); with no MAIL_PASS the dev inbox takes the mail
	MAIL_USER: "contact@dataarena.example.test",
	MAIL_PASS: "",
	MAIL_TRANSPORT: "",
	WT_BASE_URL: `http://127.0.0.1:${APP_PORT}`,
};

const sh = (cmd, a, opts = {}) =>
	spawnSync(cmd, a, { cwd: root, env, stdio: "inherit", ...opts });
const mongosh = js =>
	spawnSync(
		"docker",
		[
			"exec",
			"arena-mongo",
			"mongosh",
			"--port",
			"27018",
			"--quiet",
			"--eval",
			js,
		],
		{ encoding: "utf8" }
	);
const up = async url => {
	try {
		return (await fetch(url)).ok;
	} catch {
		return false;
	}
};
const waitFor = async (url, what, ms = 90_000) => {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (await up(url)) return;
		await new Promise(r => setTimeout(r, 500));
	}
	throw new Error(`${what} did not come up at ${url}`);
};

// A server left over from an earlier run would keep serving its old build (and make the new one fail with
// EADDRINUSE), so whatever listens on our two ports is stopped before a build and a start. (`ss`, not `lsof`:
// lsof does not see these sockets everywhere.)
const listeners = port => {
	const r = spawnSync("ss", ["-H", "-ltnp", `sport = :${port}`], {
		encoding: "utf8",
	});
	return [...r.stdout.matchAll(/pid=(\d+)/g)].map(m => Number(m[1]));
};
const freePort = async port => {
	for (const pid of listeners(port)) {
		try {
			process.kill(pid, "SIGTERM");
		} catch {
			/* already gone */
		}
	}
	const end = Date.now() + 10_000;
	while (Date.now() < end) {
		if (!listeners(port).length) return;
		await new Promise(r => setTimeout(r, 250));
	}
	throw new Error(`port ${port} is still in use`);
};

// ---- 1. database ----------------------------------------------------------------------------------------------
sh("docker", ["compose", "up", "-d", "--wait"]);
const serversUp =
	args.has("--fast") && (await up(`http://127.0.0.1:${APP_PORT}/api/health`));
if (args.has("--up")) {
	console.log(`up: keeping the data in ${DB}`);
} else if (args.has("--fast") && serversUp) {
	mongosh(
		`const d=db.getSiblingDB("${DB}"); d.getCollectionNames().forEach(c=>d[c].deleteMany({}))`
	);
	console.log("fast: emptied every collection, servers kept");
} else {
	const r = mongosh(`db.getSiblingDB("${DB}").dropDatabase().ok`);
	console.log(`database ${DB} dropped (${r.stdout.trim()})`);
}

if (POSTGRES && !args.has("--up") && !(args.has("--fast") && serversUp)) {
	// A database of its own, made new: the migrations as they are deployed, nothing carried over from an earlier run.
	const psql = sql =>
		spawnSync(
			"docker",
			[
				"exec",
				"arena-postgres",
				"psql",
				"-U",
				"arena",
				"-d",
				"postgres",
				"-v",
				"ON_ERROR_STOP=1",
				"-c",
				sql,
			],
			{ cwd: root, stdio: "inherit" }
		);
	psql(`DROP DATABASE IF EXISTS ${PG_DB} WITH (FORCE)`);
	if (psql(`CREATE DATABASE ${PG_DB}`).status !== 0)
		throw new Error("could not create the walkthrough PostgreSQL database");
	const migrated = sh("pnpm", ["exec", "prisma", "migrate", "deploy"]);
	if (migrated.status !== 0) throw new Error("prisma migrate deploy failed");
	console.log(`postgres ${PG_DB} created and migrated (port ${PG_PORT})`);
} else if (POSTGRES && args.has("--fast") && serversUp) {
	spawnSync(
		"docker",
		[
			"exec",
			"arena-postgres",
			"psql",
			"-U",
			"arena",
			"-d",
			PG_DB,
			"-c",
			"DO $$ DECLARE t text; BEGIN FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'_prisma_migrations' LOOP EXECUTE format('TRUNCATE %I RESTART IDENTITY CASCADE', t); END LOOP; END $$",
		],
		{ cwd: root, stdio: "inherit" }
	);
}

// ---- 2. build ---------------------------------------------------------------------------------------------------
const children = [];
const stop = () => {
	if (args.has("--keep-up")) return;
	// each server leads its own process group (pnpm starts next-server beneath it): stop the whole group
	for (const c of children) {
		try {
			process.kill(-c.pid, "SIGTERM");
		} catch {
			c.kill("SIGTERM");
		}
	}
};
process.on("exit", stop);
process.on("SIGINT", () => process.exit(130));

fs.mkdirSync(path.join(out, "_logs"), { recursive: true });
if (!serversUp) {
	await freePort(APP_PORT);
	await freePort(MOCK_PORT);
	await freePort(MOCK_TLS_PORT);
	if (!fs.existsSync(path.join(CERTS, "cert.pem"))) {
		fs.mkdirSync(CERTS, { recursive: true });
		const made = spawnSync(
			"openssl",
			[
				"req",
				"-x509",
				"-newkey",
				"rsa:2048",
				"-nodes",
				"-days",
				"30",
				"-keyout",
				path.join(CERTS, "key.pem"),
				"-out",
				path.join(CERTS, "cert.pem"),
				"-subj",
				"/CN=127.0.0.1",
				"-addext",
				"subjectAltName=IP:127.0.0.1",
			],
			{ stdio: "ignore" }
		);
		if (made.status !== 0)
			throw new Error("openssl could not make the stand-in's certificate");
	}
	if (!args.has("--skip-build")) {
		console.log("building (production, dev inbox on)...");
		const b = sh("pnpm", ["build"], { stdio: ["ignore", "ignore", "inherit"] });
		if (b.status !== 0) process.exit(b.status ?? 1);
	}
	// ---- 3. servers -----------------------------------------------------------------------------------------------
	const logs = n => fs.openSync(path.join(out, "_logs", n), "w");
	const mock = spawn(
		"pnpm",
		["exec", "tsx", "tests/walkthrough/mock-provider/server.ts"],
		{
			cwd: root,
			env: {
				...env,
				PORT: String(MOCK_PORT),
				MOCK_TLS_PORT: String(MOCK_TLS_PORT),
				MOCK_TLS_KEY: path.join(CERTS, "key.pem"),
				MOCK_TLS_CERT: path.join(CERTS, "cert.pem"),
				MOCK_LOG: path.join(out, "_logs/mock-provider-calls.log"),
			},
			stdio: ["ignore", logs("mock-provider.log"), logs("mock-provider.log")],
			detached: true, // its own process group; --keep-up leaves it running, otherwise stop() ends the group
		}
	);
	const app = spawn("pnpm", ["start"], {
		cwd: root,
		env,
		stdio: ["ignore", logs("app.log"), logs("app.log")],
		detached: true, // its own process group; --keep-up leaves it running, otherwise stop() ends the group
	});
	children.push(mock, app);
	await waitFor(`http://127.0.0.1:${MOCK_PORT}/health`, "mock provider");
	await waitFor(`http://127.0.0.1:${APP_PORT}/api/health`, "app");
}

if (args.has("--up")) {
	console.log(
		`servers up: app http://127.0.0.1:${APP_PORT}, mock provider http://127.0.0.1:${MOCK_PORT}`
	);
	process.exit(0);
}

// ---- 4. the run -------------------------------------------------------------------------------------------------
fs.rmSync(path.join(out, "_pw"), { recursive: true, force: true });
const run = sh("pnpm", [
	"exec",
	"playwright",
	"test",
	"-c",
	"playwright.walkthrough.config.ts",
]);

// ---- 5. outcome -------------------------------------------------------------------------------------------------
const evidence = path.join(out, "_evidence", stamp);
const keep = () => {
	fs.mkdirSync(evidence, { recursive: true });
	for (const d of ["_run", "_pw", "_logs"])
		if (fs.existsSync(path.join(out, d)))
			fs.cpSync(path.join(out, d), path.join(evidence, d), { recursive: true });
	console.log(`evidence kept in ${path.relative(root, evidence)}`);
};
if (run.status !== 0) {
	keep();
	const progress = sh("node", [
		"scripts/walkthrough-report.mjs",
		"--progress",
		evidence,
	]);
	process.exit(run.status ?? 1);
}
const report = sh("node", ["scripts/walkthrough-report.mjs"]);
if (report.status !== 0) {
	keep();
	process.exit(report.status ?? 1);
}
// Green and every row ticked: leave through process.exit so the servers this script started are stopped
// (without it they keep the process alive and the run never ends).
process.exit(0);
