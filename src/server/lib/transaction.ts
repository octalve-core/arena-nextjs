import { AsyncLocalStorage } from "node:async_hooks";
import mongoose, { type ClientSession } from "mongoose";
import type { Prisma } from "../generated/prisma/client";
import { coreStore } from "./data-store";

// One unit of work across several documents (ADR 0014): everything the repositories write inside
// `inTransaction` is committed together or not at all. The session travels in an AsyncLocalStorage, so the
// services do not pass it around and a repository cannot forget which unit of work it belongs to.
//
// There are two kinds of unit of work, and `DATA_STORE_CORE` (data-store.ts) says which one `inTransaction` makes: a
// MongoDB session, or one PostgreSQL transaction (ADR 0015, stage 3). A repository asks for what it needs
// (`inSession()` for Mongoose, `currentTransaction()` for Prisma) and gets nothing when the unit of work is the other
// kind, so it can never half-join one.
//
// Rules for the work passed in:
//   - only database work through the repositories: no provider calls, no mail (it may run more than once,
//     because MongoDB asks for a retry when two units of work touch the same document);
//   - keep every variable it changes inside it, for the same reason;
//   - one operation at a time (no Promise.all on repository calls): a session runs one operation at a time.

// On globalThis so a second copy of this module (a dev hot-reload) still sees the same unit of work.
type UnitOfWork = { session?: ClientSession; tx?: Prisma.TransactionClient };
const globalStore = globalThis as unknown as {
	__arenaUnitOfWork?: AsyncLocalStorage<UnitOfWork>;
};
const store = (globalStore.__arenaUnitOfWork ??=
	new AsyncLocalStorage<UnitOfWork>());

/** The MongoDB session of the unit of work this call runs inside, if there is one and it is a MongoDB one. */
export const currentSession = (): ClientSession | undefined =>
	store.getStore()?.session;

/** The PostgreSQL transaction this call runs inside, if there is one and it is a PostgreSQL one. */
export const currentTransaction = (): Prisma.TransactionClient | undefined =>
	store.getStore()?.tx;

/** A Mongoose call's options with the current unit of work's session added (unchanged outside one). */
export const inSession = <T extends object>(
	options?: T
): T & { session?: ClientSession } => {
	const session = currentSession();
	return (session ? { ...options, session } : { ...options }) as T & {
		session?: ClientSession;
	};
};

/** A standalone MongoDB server answers a transaction with code 20; the money paths then refuse to run. */
const isNotReplicaSet = (error: any) =>
	error?.code === 20 ||
	/Transaction numbers are only allowed on a replica set/i.test(
		String(error?.message)
	);

export class TransactionsUnavailable extends Error {
	constructor() {
		super(
			"MongoDB must run as a replica set: changes to money are made in transactions (ADR 0014, docs/DEPLOYMENT.md)"
		);
		this.name = "TransactionsUnavailable";
	}
}

/** What PostgreSQL says when two units of work met and one has to go again: a write conflict or a deadlock. */
const isRetryable = (error: any) =>
	error?.code === "P2034" ||
	// The database's own code is what decides, never the message: Prisma's messages are replaced before they leave the
	// client (prisma-errors.ts), and `meta` still has the code PostgreSQL gave.
	["40001", "40P01"].includes(
		String(
			error?.meta?.driverAdapterError?.cause?.originalCode ??
				error?.meta?.code ??
				error?.cause?.code
		)
	) ||
	/deadlock detected|could not serialize access/i.test(String(error?.message));

/** How many times a PostgreSQL unit of work is tried when it loses to another (MongoDB's driver retries the same way). */
export const POSTGRES_ATTEMPTS = 3;

async function inPostgres<T>(work: () => Promise<T>): Promise<T> {
	// Imported here, not at the top: a process that runs on MongoDB never loads the PostgreSQL client.
	const { getPrisma } = await import("./prisma");
	for (let attempt = 1; ; attempt++) {
		try {
			return await getPrisma().$transaction(tx => store.run({ tx }, work));
		} catch (error) {
			if (attempt < POSTGRES_ATTEMPTS && isRetryable(error)) continue;
			throw error;
		}
	}
}

async function inMongo<T>(work: () => Promise<T>): Promise<T> {
	const session = await mongoose.startSession();
	try {
		let result: T;
		await session.withTransaction(
			async () => {
				result = await store.run({ session }, work);
			},
			{
				readConcern: { level: "snapshot" },
				writeConcern: { w: "majority" },
			}
		);
		return result!;
	} catch (error) {
		if (isNotReplicaSet(error)) {
			console.error(new TransactionsUnavailable().message);
			throw new TransactionsUnavailable();
		}
		throw error;
	} finally {
		await session.endSession();
	}
}

/**
 * Runs `work` as one unit of work and returns what it returned. If it throws, nothing it wrote is kept and the
 * error is rethrown. Inside another unit of work it simply joins it.
 */
export async function inTransaction<T>(work: () => Promise<T>): Promise<T> {
	if (store.getStore()) return work();
	return coreStore() === "postgres" ? inPostgres(work) : inMongo(work);
}
