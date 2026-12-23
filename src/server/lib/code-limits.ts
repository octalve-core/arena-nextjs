import { FailureLimiter } from "./secret-gate";

/**
 * Limits on the public e-mail-code endpoints (ISS-0057). The codes are short and the endpoints that take them are
 * open to anyone, so the mount's call rate (300 a minute per address) is not a limit on guessing. A password
 * reset code therefore works only with the e-mail address it was sent to, for half an hour, and only so many
 * wrong ones are accepted per account. The counts are in PostgreSQL, so the limits hold however many server
 * processes there are.
 */
const WINDOW_MS = 15 * 60_000;

/**
 * WRONG codes per address, for activation (`/user/otp`) and the password reset code (`/user/reset-password`).
 * Never cleared by a right code: a person who owns one valid code (their own sign-up) must not be able to
 * buy back their guesses with it.
 */
export const wrongCodes = new FailureLimiter("wrong-codes", 10, WINDOW_MS);

/** How long a password reset code can be used, from when it was sent. */
export const RESET_CODE_MS = 30 * 60_000;

/**
 * WRONG reset codes per account in a day, from however many addresses. Asking for a new code does not clear it.
 */
export const wrongResetCodes = new FailureLimiter(
	"wrong-reset-codes",
	10,
	24 * 60 * 60_000
);

/** Messages asking for a code, per address of the requester (a person does not ask for 30 in a quarter of an hour). */
export const codeRequestsFrom = new FailureLimiter(
	"code-requests-from",
	30,
	WINDOW_MS
);

/** Messages carrying a code, per e-mail address they are sent to (stops mailing somebody else a flood). */
export const codesMailedTo = new FailureLimiter(
	"codes-mailed-to",
	5,
	WINDOW_MS
);

/** For tests: forget every count. */
export const resetCodeLimits = async () => {
	await wrongCodes.reset();
	await wrongResetCodes.reset();
	await codeRequestsFrom.reset();
	await codesMailedTo.reset();
};
