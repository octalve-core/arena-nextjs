import { postgresLoginAttemptRepository } from "./postgres/login-attempt";

/** Failed-login counting and the temporary suspension that follows too many attempts. */
export interface LoginAttemptRepository {
	findByUser(userId: unknown): PromiseLike<any>;
	/**
	 * Counts a sign-in attempt before the password is checked, and answers its number: `attempt` is 1 for the first
	 * since the last success. Attempts made at the same moment each get a different number.
	 */
	takeAttempt(userId: unknown): PromiseLike<{ _id: string; attempt: number }>;
	/** Suspends the account until `until`. */
	suspend(id: unknown, until: Date): PromiseLike<any>;
	/** Forgets the person's login record altogether (the agent's "reset login": the count and any suspension go). */
	removeForUser(userId: unknown): PromiseLike<unknown>;
	/** A successful login: the failed attempts so far are forgotten. */
	clearAttempts(userId: unknown): PromiseLike<any>;
	/** Ends a suspension that has run out: attempts back to zero, active again, one more suspension counted. */
	reactivate(id: unknown, noOfSuspension: number): PromiseLike<any>;
}

export const loginAttemptRepository: LoginAttemptRepository =
	postgresLoginAttemptRepository;
