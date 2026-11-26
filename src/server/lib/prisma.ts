import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../generated/prisma/client";
import { runtimeDatabaseUrl } from "./db-url";
import { cleanPrismaError } from "./prisma-errors";
import { logError } from "./logger";

/**
 * The PostgreSQL client (ADR 0015). Modelled on the owner's AlEemaan project (`src/lib/db.ts` there), with Prisma 7's
 * driver adapter: Prisma no longer opens the connection itself, a `pg` pool does.
 *
 *  - ONE client per process, kept on `globalThis` as `db.ts` keeps its MongoDB connection, so a hot reload or a warm
 *    serverless instance reuses it instead of opening a pool per request.
 *  - LAZY: importing this module connects to nothing and reads no environment variable. The client is made by the
 *    first `getPrisma()`, and the pool connects on the first query. Unit tests, and the application while it still
 *    runs on MongoDB, are unaffected.
 *  - The address is the RUNNING app's (`runtimeDatabaseUrl()`: DATABASE_URL_POOLED when set, else DATABASE_URL). The
 *    command line never comes through here (prisma.config.ts).
 *  - Generous time limits. A query is a network hop away and a Neon compute that has been idle takes a moment to
 *    wake: Prisma's own defaults (2 s to wait for a transaction, 5 s to run it) failed first-run setup in AlEemaan
 *    against a hosted database, so they are 15 s and 60 s here.
 *  - Nothing here logs an address (it holds a password); a pool error is logged by message only.
 *
 * This file is for `src/server/repositories/` and the tests (ADR 0015: Prisma stays inside the repositories).
 */
export { Prisma };
export type { PrismaClient };

/** How long a transaction may wait for a connection, and how long it may run (milliseconds). */
export const TRANSACTION_OPTIONS = {
	maxWait: 15_000,
	timeout: 60_000,
} as const;
/** How long to wait for a connection to the server, a cold Neon compute included. */
export const CONNECT_TIMEOUT_MS = 15_000;

/** What a repository method runs its queries on: the client, or the one a transaction hands it. */
export type PrismaExecutor = PrismaClient | Prisma.TransactionClient;

/** A client for `connectionString`. Exported for the tests, which make their own, pointed at the test database. */
export function createPrismaClient(connectionString: string): PrismaClient {
	const adapter = new PrismaPg(
		{ connectionString, connectionTimeoutMillis: CONNECT_TIMEOUT_MS },
		{
			// An idle connection the server (or a pooler) dropped is an event on the pool; with nobody listening it would
			// take the whole process down.
			onPoolError: error => logError("postgres.pool_error", error),
		}
	);
	const client = new PrismaClient({
		adapter,
		transactionOptions: TRANSACTION_OPTIONS,
	});
	// Every query, a transaction's included, answers a failure with a message that cannot leak (prisma-errors.ts).
	return client.$extends({
		name: "clean-error-messages",
		query: {
			async $allOperations({ args, query }) {
				try {
					return await query(args);
				} catch (error) {
					throw cleanPrismaError(error);
				}
			},
		},
	}) as unknown as PrismaClient;
}

const globalCache = globalThis as unknown as {
	__arenaPrisma?: PrismaClient;
};

/** The process's one client, made on first use. Throws (without repeating an address) when the address is unusable. */
export function getPrisma(): PrismaClient {
	if (!globalCache.__arenaPrisma)
		globalCache.__arenaPrisma = createPrismaClient(runtimeDatabaseUrl());
	return globalCache.__arenaPrisma;
}

/** Closes the process's client, if there is one (scripts and tests that must exit; a server never needs it). */
export async function disconnectPrisma(): Promise<void> {
	const client = globalCache.__arenaPrisma;
	globalCache.__arenaPrisma = undefined;
	await client?.$disconnect();
}

/**
 * Runs `work` as ONE database transaction on the process's client. The seam Stage 3's `inTransaction` will use; until
 * then it is only a typed shortcut (the MongoDB `inTransaction` in transaction.ts is untouched).
 */
export const pgTransaction = <T>(
	work: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> => getPrisma().$transaction(work);
