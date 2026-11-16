import { AsyncLocalStorage } from "node:async_hooks";
import mongoose, { type ClientSession } from "mongoose";

// One unit of work across several documents (ADR 0014): everything the repositories write inside
// `inTransaction` is committed together or not at all. The session travels in an AsyncLocalStorage, so the
// services do not pass it around and a repository cannot forget which unit of work it belongs to.
//
// Rules for the work passed in:
//   - only database work through the repositories: no provider calls, no mail (it may run more than once,
//     because MongoDB asks for a retry when two units of work touch the same document);
//   - keep every variable it changes inside it, for the same reason;
//   - one operation at a time (no Promise.all on repository calls): a session runs one operation at a time.

// On globalThis so a second copy of this module (a dev hot-reload) still sees the same unit of work.
const globalStore = globalThis as unknown as {
	__arenaUnitOfWork?: AsyncLocalStorage<ClientSession>;
};
const store = (globalStore.__arenaUnitOfWork ??=
	new AsyncLocalStorage<ClientSession>());

/** The session of the unit of work this call runs inside, if any. */
export const currentSession = (): ClientSession | undefined => store.getStore();

/** A Mongoose call's options with the current unit of work's session added (unchanged outside one). */
export const inSession = <T extends object>(
	options?: T
): T & { session?: ClientSession } => {
	const session = store.getStore();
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

/**
 * Runs `work` as one unit of work and returns what it returned. If it throws, nothing it wrote is kept and the
 * error is rethrown. Inside another unit of work it simply joins it.
 */
export async function inTransaction<T>(work: () => Promise<T>): Promise<T> {
	if (store.getStore()) return work();
	const session = await mongoose.startSession();
	try {
		let result: T;
		await session.withTransaction(
			async () => {
				result = await store.run(session, work);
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
