import { postgresRateLimitRepository } from "./postgres/rate-limit";

/**
 * Counters that every server process shares (ISS-0057, ISS-0058): how many wrong guesses or requests a key has made
 * in the current window of a scope. A hit after the window has ended starts a new one.
 */
export interface RateLimitRepository {
	/** The count in the current window (0 when there is none, or it has ended). */
	count(scope: string, key: string): PromiseLike<number>;
	/** One more hit; starts a window of `windowMs` when there is none. Answers the count including this hit. */
	add(scope: string, key: string, windowMs: number): PromiseLike<number>;
	/** One hit less in the current window (never below zero). */
	remove(scope: string, key: string): PromiseLike<unknown>;
	clear(scope: string, key: string): PromiseLike<unknown>;
	/** Forgets every count of a scope (tests). */
	clearScope(scope: string): PromiseLike<unknown>;
}

export const rateLimitRepository: RateLimitRepository =
	postgresRateLimitRepository;
