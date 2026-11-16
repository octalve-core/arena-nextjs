/**
 * The rule for a new password on the registration form, and the sentence that says what it is (WT-015: the text
 * used to promise an uppercase and a lowercase letter that the check never looked for). One place, so the words
 * and the check cannot drift apart again.
 */
export const PASSWORD_RULE =
	"Password must be at least 8 characters long and contain at least 1 number and 1 special character";

// eslint-disable-next-line no-useless-escape
const SPECIAL = /[`!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~]/;

/** Why a password is not acceptable, or null when it is. */
export const passwordProblem = (password: string | undefined): string | null =>
	!password ||
	password.length < 8 ||
	!/\d/.test(password) ||
	!SPECIAL.test(password)
		? PASSWORD_RULE
		: null;
