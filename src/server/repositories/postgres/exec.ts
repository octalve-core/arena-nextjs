import { currentTransaction } from "../../lib/transaction";
import { getPrisma, type Prisma, type PrismaExecutor } from "../../lib/prisma";

/**
 * What a PostgreSQL repository runs its queries on: the transaction of the unit of work it is called inside, or the
 * process's client outside one (the counterpart of `inSession()` for Mongoose).
 */
export const exec = (): PrismaExecutor => currentTransaction() ?? getPrisma();

/**
 * Runs `work` inside a transaction: the unit of work's own when there is one, else a short one of its own. For a
 * claim ("change it only while it is still in the state I saw"), which has to lock a row, read it and change it
 * without anyone in between.
 */
export const inUnit = <T>(
	work: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> => {
	const tx = currentTransaction();
	return tx ? work(tx) : getPrisma().$transaction(work);
};
