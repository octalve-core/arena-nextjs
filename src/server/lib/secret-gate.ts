import crypto from "node:crypto";

const sha256 = (value: string) =>
	crypto.createHash("sha256").update(value).digest();

/** Equal-length digests: neither throws nor leaks the secret's length or a matching prefix. */
export const sameSecret = (given: string, expected: string): boolean =>
	crypto.timingSafeEqual(sha256(given), sha256(expected));

/** Where a limiter keeps its counts. */
export interface CounterStore {
	/** The count in the current window (0 when there is none, or it has ended). */
	count(scope: string, key: string): PromiseLike<number>;
	/** One more hit; starts a window of `windowMs` when there is none. */
	add(scope: string, key: string, windowMs: number): PromiseLike<number>;
	/** One hit less in the current window. */
	remove(scope: string, key: string): PromiseLike<unknown>;
	clear(scope: string, key: string): PromiseLike<unknown>;
	clearScope(scope: string): PromiseLike<unknown>;
}

/** Counts in this process's memory: for tests, and for a limit that only needs to hold for one process. */
export const memoryCounters = (): CounterStore => {
	const hits = new Map<string, { count: number; resetAt: number }>();
	const id = (scope: string, key: string) => `${scope}\u0000${key}`;
	const live = (scope: string, key: string) => {
		const entry = hits.get(id(scope, key));
		return entry && entry.resetAt > Date.now() ? entry : undefined;
	};
	return {
		count: async (scope, key) => live(scope, key)?.count ?? 0,
		add: async (scope, key, windowMs) => {
			const now = Date.now();
			// keys that were only ever seen once (a scan over many addresses) must not pile up for ever
			if (hits.size > 5000)
				for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
			const entry = live(scope, key) ?? { count: 0, resetAt: now + windowMs };
			entry.count += 1;
			hits.set(id(scope, key), entry);
			return entry.count;
		},
		remove: async (scope, key) => {
			const entry = live(scope, key);
			if (entry && entry.count > 0) entry.count -= 1;
		},
		clear: async (scope, key) => {
			hits.delete(id(scope, key));
		},
		clearScope: async scope => {
			for (const k of hits.keys())
				if (k.startsWith(`${scope}\u0000`)) hits.delete(k);
		},
	};
};

/**
 * Counts WRONG guesses (or requests) per key in a fixed window, so a shared secret or a short code cannot be
 * brute-forced. The counts are kept in PostgreSQL unless a store is given, so the limit holds however many server
 * processes there are (ISS-0057, ISS-0058): with the counts in each process's memory the real limit was the limit times
 * the number of processes. A correct guess clears the key when the caller says so (`succeed`).
 */
export class FailureLimiter {
	constructor(
		private readonly scope: string,
		private readonly limit: number,
		private readonly windowMs: number,
		private readonly store?: CounterStore
	) {}

	private async counters(): Promise<CounterStore> {
		if (this.store) return this.store;
		// loaded on first use: the repository is not needed by a limiter that was given a store
		return (await import("../repositories/rate-limit.repository"))
			.rateLimitRepository;
	}

	/** A caller whose address is unknown shares one bucket: no address is no way around the limit. */
	private static keyOf = (key: unknown) =>
		typeof key === "string" && key ? key : "unknown";

	async blocked(key: string): Promise<boolean> {
		return (
			(await (
				await this.counters()
			).count(this.scope, FailureLimiter.keyOf(key))) >= this.limit
		);
	}
	/**
	 * Counts this attempt and says whether it is still within the limit. For a short secret, call this BEFORE checking
	 * it: with `blocked` then `fail`, guesses sent together all pass the first before any is counted. A right guess
	 * is followed by `release` (give this one back) or `succeed` (forget them all).
	 */
	async take(key: string): Promise<boolean> {
		const count = await (
			await this.counters()
		).add(this.scope, FailureLimiter.keyOf(key), this.windowMs);
		return count <= this.limit;
	}
	/** Gives back the attempt `take` counted. */
	async release(key: string): Promise<void> {
		await (await this.counters()).remove(this.scope, FailureLimiter.keyOf(key));
	}
	async fail(key: string): Promise<void> {
		await (
			await this.counters()
		).add(this.scope, FailureLimiter.keyOf(key), this.windowMs);
	}
	async succeed(key: string): Promise<void> {
		await (await this.counters()).clear(this.scope, FailureLimiter.keyOf(key));
	}
	/** Forgets every count of this limiter (tests). */
	async reset(): Promise<void> {
		await (await this.counters()).clearScope(this.scope);
	}
}
