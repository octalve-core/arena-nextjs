import { AsyncLocalStorage } from "node:async_hooks";
import type { Prisma } from "../generated/prisma/client";

// One unit of work across several rows (ADR 0014, ADR 0015): everything the repositories write inside `inTransaction`
// is committed together or not at all. It is ONE PostgreSQL transaction, carried in an AsyncLocalStorage, so the
// services do not pass it around and a repository cannot forget which unit of work it belongs to (`exec()` in
// repositories/postgres/exec.ts hands it the transaction's client, or the plain one outside a unit of work).
//
// Rules for the work passed in:
//   - only database work through the repositories: no provider calls, no mail (it may run more than once, because
//     PostgreSQL asks for a retry when two units of work meet in a deadlock or a write conflict);
//   - keep every variable it changes inside it, for the same reason.

// On globalThis so a second copy of this module (a dev hot-reload) still sees the same unit of work.
type UnitOfWork = { tx?: Prisma.TransactionClient };
const globalStore = globalThis as unknown as {
	__arenaUnitOfWork?: AsyncLocalStorage<UnitOfWork>;
};
const store = (globalStore.__arenaUnitOfWork ??=
	new AsyncLocalStorage<UnitOfWork>());

/** The PostgreSQL transaction this call runs inside, if there is one. */
export const currentTransaction = (): Prisma.TransactionClient | undefined =>
	store.getStore()?.tx;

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

/** How many times a PostgreSQL unit of work is tried when it loses to another . */
export const POSTGRES_ATTEMPTS = 3;

async function inPostgres<T>(work: () => Promise<T>): Promise<T> {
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

/**
 * Runs `work` as one unit of work and returns what it returned. If it throws, nothing it wrote is kept and the
 * error is rethrown. Inside another unit of work it simply joins it.
 */
export async function inTransaction<T>(work: () => Promise<T>): Promise<T> {
	if (store.getStore()) return work();
	return inPostgres(work);
}
