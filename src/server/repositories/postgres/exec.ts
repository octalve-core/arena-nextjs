import { currentTransaction } from "../../lib/transaction";
import { getPrisma, type PrismaExecutor } from "../../lib/prisma";

/**
 * What a PostgreSQL repository runs its queries on: the transaction of the unit of work it is called inside, or the
 * process's client outside one (the counterpart of `inSession()` for Mongoose).
 */
export const exec = (): PrismaExecutor => currentTransaction() ?? getPrisma();
