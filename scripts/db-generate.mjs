// Generates the Prisma client (src/server/generated/prisma, not committed) from prisma/schema.prisma.
// Runs after `pnpm install` and before `next build`, so a fresh checkout, CI and a deploy all have it. It needs no
// database. A production-only install (`pnpm install --prod`) has no Prisma command line, and a deploy that installs
// that way builds elsewhere: it is skipped, not failed. Any other failure (a broken schema) stops the install.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
try {
	require.resolve("prisma/package.json");
} catch {
	console.log("db-generate: the prisma command line is not installed, skipped");
	process.exit(0);
}

const result = spawnSync("pnpm", ["exec", "prisma", "generate"], {
	stdio: "inherit",
	shell: process.platform === "win32",
});
process.exit(result.status ?? 1);
