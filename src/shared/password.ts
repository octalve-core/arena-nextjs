/**
 * The rule for a NEW password (register, reset, change), and the sentence that says what it is. One place, shared by
 * the form and the API, so the words and the checks cannot drift apart: the form promised an uppercase and a
 * lowercase letter it never looked for (WT-015), and the API accepted 6 characters where the form asked for 8
 * (ISS-0042). Not used for logging in: existing accounts keep their old passwords.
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
