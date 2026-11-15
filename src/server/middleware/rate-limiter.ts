import type { ApiRequest, ApiResponse, NextFn } from "../http/types";

interface Options {
	windowMs: number;
	max: number;
}

/**
 * Fixed-window, in-memory limiter keyed by client IP. Mirrors the legacy
 * express-rate-limit settings (draft-6 `RateLimit-*` headers). State is per
 * server instance; use a shared store (Redis) if you scale horizontally.
 */
const rateLimit = ({ windowMs, max }: Options) => {
	const hits = new Map<string, { count: number; resetAt: number }>();

	return (req: ApiRequest, res: ApiResponse, next: NextFn) => {
		const now = Date.now();

		if (hits.size > 5000) {
			for (const [key, value] of hits)
				if (value.resetAt <= now) hits.delete(key);
		}

		let entry = hits.get(req.ip);
		if (!entry || entry.resetAt <= now) {
			entry = { count: 0, resetAt: now + windowMs };
			hits.set(req.ip, entry);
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
