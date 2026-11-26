#!/usr/bin/env node
// A new, migrated PostgreSQL database for the authenticated e2e run (pnpm e2e:full): dropped and created inside the
// compose container (pnpm db:up), then the migrations as they are deployed. Local only: the container is this machine's.
//   ARENA_PG_PORT=5435 node scripts/e2e-database.mjs     (5433 unless the compose file was started on another port)
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const NAME = "data_arena_e2e";
const port = process.env.ARENA_PG_PORT?.trim() || "5433";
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
if (psql(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).status !== 0)
	process.exit(1);
if (psql(`CREATE DATABASE ${NAME}`).status !== 0) process.exit(1);
const migrated = spawnSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
	cwd: root,
	stdio: "inherit",
	env: {
		...process.env,
		DATABASE_URL: `postgresql://arena:arena@127.0.0.1:${port}/${NAME}`,
	},
});
process.exit(migrated.status ?? 1);
