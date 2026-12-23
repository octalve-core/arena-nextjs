// pnpm preflight [path/to/.env.production]
// Checks the production environment variables (from the file given, else from this shell's environment) and
// exits 1 when something is not fit for real money. Prints variable NAMES only, never a value.
import { existsSync } from "node:fs";
import { preflight, readyToGoLive } from "../src/server/lib/preflight";

const file = process.argv[2];
if (file) {
	if (!existsSync(file)) {
		console.error(`preflight: ${file} does not exist`);
		process.exit(2);
	}
	process.loadEnvFile(file);
}

const checks = preflight(process.env);
const mark = { fail: "FAIL", warn: "warn", ok: "ok  " } as const;
for (const level of ["fail", "warn", "ok"] as const)
	for (const c of checks.filter(x => x.level === level))
		console.log(`${mark[level]}  ${c.message}`);

const fails = checks.filter(c => c.level === "fail").length;
const warns = checks.filter(c => c.level === "warn").length;
console.log(
	`\n${readyToGoLive(checks) ? "READY" : "NOT READY"}: ${fails} to fix, ${warns} to read`
);
process.exit(readyToGoLive(checks) ? 0 : 1);
