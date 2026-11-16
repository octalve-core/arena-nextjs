import type { ApiRequest, ApiResponse, NextFn } from "../http/types";
import { rateLimitKey } from "../lib/rate-limit-key";

interface Options {
	windowMs: number;
	max: number;
}

/**
 * Fixed-window, in-memory limiter. The legacy limits and `RateLimit-*` headers (draft-6) are kept; what a request
 * counts against is the signed-in person, or the address for everyone else (see rate-limit-key.ts). State is per
 * server instance; use a shared store (Redis) if you scale horizontally.
 */
export const rateLimit = ({ windowMs, max }: Options) => {
	const hits = new Map<string, { count: number; resetAt: number }>();

	return (req: ApiRequest, res: ApiResponse, next: NextFn) => {
		const now = Date.now();

		if (hits.size > 5000) {
			for (const [key, value] of hits)
				if (value.resetAt <= now) hits.delete(key);
		}

		const key = rateLimitKey(req);
		let entry = hits.get(key);
		if (!entry || entry.resetAt <= now) {
			entry = { count: 0, resetAt: now + windowMs };
			hits.set(key, entry);
		}
		entry.count += 1;

		const resetSeconds = Math.max(0, Math.ceil((entry.resetAt - now) / 1000));
		res.set("RateLimit-Limit", max);
		res.set("RateLimit-Remaining", Math.max(0, max - entry.count));
		res.set("RateLimit-Reset", resetSeconds);

		if (entry.count > max) {
			res.set("Retry-After", resetSeconds);
			return res.status(429).json({
				error: [
					{
						msg: "Too many requests, please try again later.",
						param: "rate_limit",
					},
				],
			});
		}
		next();
	};
};

const apiLimiter = rateLimit({ windowMs: 1 * 60 * 1000, max: 60 });
const apiLimiterDouble = rateLimit({ windowMs: 1 * 60 * 1000, max: 60 * 2 });
const apiLimiterFive = rateLimit({ windowMs: 1 * 60 * 1000, max: 60 * 5 });

export { apiLimiter, apiLimiterDouble, apiLimiterFive };
