import { FailureLimiter } from "./secret-gate";

/**
 * Limits on the public e-mail-code endpoints (ISS-0057). The codes are five digits and the endpoints that take
 * them are open to anyone, so the mount's call rate (300 a minute per address) is not a limit on guessing: a
 * code that is alive could be found in about three hours from one address, and a password reset needs only the
 * code. In-process, like the rest of the rate limiting (see DEPLOYMENT.md).
 */
const WINDOW_MS = 15 * 60_000;

/**
 * WRONG codes per address, for activation (`/user/otp`) and the password reset code (`/user/reset-password`).
 * Never cleared by a right code: a person who owns one valid code (their own sign-up) must not be able to
 * buy back their guesses with it.
 */
export const wrongCodes = new FailureLimiter(10, WINDOW_MS);

/** Messages asking for a code, per address of the requester (a person does not ask for 30 in a quarter of an hour). */
export const codeRequestsFrom = new FailureLimiter(30, WINDOW_MS);

/** Messages carrying a code, per e-mail address they are sent to (stops mailing somebody else a flood). */
export const codesMailedTo = new FailureLimiter(5, WINDOW_MS);

/** For tests: forget every count. */
export const resetCodeLimits = () => {
	wrongCodes.reset();
	codeRequestsFrom.reset();
	codesMailedTo.reset();
};
