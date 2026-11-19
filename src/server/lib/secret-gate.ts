import crypto from "node:crypto";

const sha256 = (value: string) =>
	crypto.createHash("sha256").update(value).digest();

/** Equal-length digests: neither throws nor leaks the secret's length or a matching prefix. */
export const sameSecret = (given: string, expected: string): boolean =>
	crypto.timingSafeEqual(sha256(given), sha256(expected));

/**
 * Counts WRONG guesses per key (an IP) in a fixed window, so a shared secret cannot be brute-forced. A correct
 * guess clears the key. In-process, like the rest of the rate limiting (see DEPLOYMENT.md).
 */
export class FailureLimiter {
	private hits = new Map<string, { count: number; resetAt: number }>();
	constructor(
		private readonly limit: number,
		private readonly windowMs: number
	) {}

	private entry(key: string) {
		const now = Date.now();
		// keys that were only ever seen once (a scan over many addresses) must not pile up for ever
		if (this.hits.size > 5000)
			for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
		let entry = this.hits.get(key);
		if (!entry || entry.resetAt <= now) {
			entry = { count: 0, resetAt: now + this.windowMs };
			this.hits.set(key, entry);
		}
		return entry;
	}

	blocked(key: string): boolean {
		return this.entry(key).count >= this.limit;
	}
	fail(key: string): void {
		this.entry(key).count += 1;
	}
	succeed(key: string): void {
		this.hits.delete(key);
	}
	/** Forgets every count (tests). */
	reset(): void {
		this.hits.clear();
	}
}
