// The Prisma command line's settings (ADR 0015). Prisma 7 no longer reads `.env` and no longer takes the address from
// schema.prisma, so both are done here.
//
// The command line (generate, migrate, studio) uses the DIRECT address, DATABASE_URL, never DATABASE_URL_POOLED: a
// pooler in transaction mode cannot hold the session lock a migration takes. The running app is configured elsewhere
// (src/server/lib/prisma.ts).
import { defineConfig } from "prisma/config";
import { directDatabaseUrl } from "./src/server/lib/db-url";

// Developer machines keep settings in .env.local (as Next.js does); CI and servers provide real environment variables.
// loadEnvFile never overrides a variable that is already set, so a variable given on the command line wins.
for (const file of [".env.local", ".env"]) {
	try {
		process.loadEnvFile(file);
	} catch {
		// no such file: fine
	}
}

export default defineConfig({
	schema: "prisma/schema.prisma",
	migrations: { path: "prisma/migrations" },
	datasource: {
		// `prisma generate` needs no database, so a missing DATABASE_URL is not an error here (the commands that
		// need one say so themselves). One that is set must be a PostgreSQL address: a MongoDB address left in the
		// variable stops here, with a message that does not repeat it.
		url: process.env.DATABASE_URL?.trim() ? directDatabaseUrl() : undefined,
	},
});
