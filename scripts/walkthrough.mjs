#!/usr/bin/env node
// pnpm walkthrough [--fast] [--skip-build] [--keep-up]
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
//   --fast        iteration loop: keep the servers up between runs and empty the collections instead of dropping the
//                 database (indexes survive). NEVER used for the final run.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const args = new Set(process.argv.slice(2));
const out = path.join(root, "out/walkthrough");
const APP_PORT = 3300;
const MOCK_PORT = 4010;
const DB = "data-arena_walkthrough";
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
	PORT: String(APP_PORT),
	BACKEND_ENDPOINT: `http://127.0.0.1:${APP_PORT}`,
	DASHBOARD_ENDPOINT: `http://127.0.0.1:${APP_PORT}`,
	PROVIDER_API_NAME: "honourworld",
	PROVIDER_API_KEY: "wt-provider-key",
	PROVIDER_API_ENDPOINT: `http://127.0.0.1:${MOCK_PORT}`,
	HONOURWORLD_API_KEY: "wt-provider-key",
	HONOURWORLD_API_ENDPOINT: `http://127.0.0.1:${MOCK_PORT}`,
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
		["exec", "arena-mongo", "mongosh", "--quiet", "--eval", js],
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

// ---- 1. database ----------------------------------------------------------------------------------------------
sh("docker", ["compose", "up", "-d", "--wait"]);
const serversUp =
	args.has("--fast") && (await up(`http://127.0.0.1:${APP_PORT}/api/health`));
if (args.has("--fast") && serversUp) {
	mongosh(
		`const d=db.getSiblingDB("${DB}"); d.getCollectionNames().forEach(c=>d[c].deleteMany({}))`
	);
	console.log("fast: emptied every collection, servers kept");
} else {
	const r = mongosh(`db.getSiblingDB("${DB}").dropDatabase().ok`);
	console.log(`database ${DB} dropped (${r.stdout.trim()})`);
}

// ---- 2. build ---------------------------------------------------------------------------------------------------
const children = [];
const stop = () => {
	if (args.has("--keep-up")) return;
	for (const c of children) c.kill("SIGTERM");
};
process.on("exit", stop);
process.on("SIGINT", () => process.exit(130));

fs.mkdirSync(path.join(out, "_logs"), { recursive: true });
if (!serversUp) {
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
				MOCK_LOG: path.join(out, "_logs/mock-provider-calls.log"),
			},
			stdio: ["ignore", logs("mock-provider.log"), logs("mock-provider.log")],
			detached: args.has("--keep-up"),
		}
	);
	const app = spawn("pnpm", ["start"], {
		cwd: root,
		env,
		stdio: ["ignore", logs("app.log"), logs("app.log")],
		detached: args.has("--keep-up"),
	});
	children.push(mock, app);
	await waitFor(`http://127.0.0.1:${MOCK_PORT}/health`, "mock provider");
	await waitFor(`http://127.0.0.1:${APP_PORT}/api/health`, "app");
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
