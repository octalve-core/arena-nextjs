import { postgresSetupLockRepository } from "./postgres/setup-lock";

/**
 * The one record that says first-run setup is under way or finished (ADR 0012). Whoever's `claim` creates it owns
 * the setup; a concurrent second request finds it there and is refused.
 */
export interface SetupLockRepository {
	/** Takes the lock. True only for the one caller that created it. */
	claim(id: string): PromiseLike<boolean>;
	release(id: string): PromiseLike<unknown>;
}

export const setupLockRepository: SetupLockRepository =
	postgresSetupLockRepository;
