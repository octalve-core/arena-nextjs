import { getPrisma, Prisma } from "../../lib/prisma";
import type { RateLimitRepository } from "../rate-limit.repository";

/**
 * The client itself, never the ambient transaction: a guess that is counted stays counted even when the request that
 * made it rolls its own work back (that is the point of counting it).
 */
const db = () => getPrisma();

/** How often a hit also sweeps every window that has ended (an indexed delete: cheap). */
const SWEEP_ONE_IN = 200;

export const postgresRateLimitRepository: RateLimitRepository = {
	count: async (scope, key) => {
		const rows = await db().$queryRaw<{ count: number }[]>(Prisma.sql`
			SELECT count FROM rate_limits
			WHERE scope = ${scope} AND key = ${key} AND reset_at > now()`);
		return Number(rows[0]?.count ?? 0);
	},
	add: async (scope, key, windowMs) => {
		const ms = Math.max(1, Math.floor(windowMs));
		// One statement: a hit inside the window adds one, the first hit after it starts a new window at 1. Two hits at
		// the same moment are both counted (the second waits for the first's row lock).
		const rows = await db().$queryRaw<{ count: number }[]>(Prisma.sql`
			INSERT INTO rate_limits (scope, key, count, reset_at)
			VALUES (${scope}, ${key}, 1, now() + (${ms}::int * interval '1 millisecond'))
			ON CONFLICT (scope, key) DO UPDATE SET
				count = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
				reset_at = CASE WHEN rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
			RETURNING count`);
		if (Math.random() < 1 / SWEEP_ONE_IN)
			await db().rateLimit.deleteMany({
				where: { resetAt: { lt: new Date() } },
			});
		return Number(rows[0].count);
	},
	remove: async (scope, key) => {
		await db().rateLimit.updateMany({
			where: { scope, key, count: { gt: 0 }, resetAt: { gt: new Date() } },
			data: { count: { decrement: 1 } },
		});
	},
	clear: async (scope, key) => {
		await db().rateLimit.deleteMany({ where: { scope, key } });
	},
	clearScope: async scope => {
		await db().rateLimit.deleteMany({ where: { scope } });
	},
};
