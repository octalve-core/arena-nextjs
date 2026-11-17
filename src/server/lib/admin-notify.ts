/**
 * Admin e-mails that must NOT receive "new user registered" notifications: `ADMIN_NOTIFY_EXCLUDE`, a comma
 * separated list. (This used to be one person's address hard-coded in `RegisterUser`.) Empty by default.
 */
export const excludedAdminEmails = (
	env: Record<string, string | undefined> = process.env
): string[] =>
	(env.ADMIN_NOTIFY_EXCLUDE ?? "")
		.split(",")
		.map(email => email.trim())
		.filter(Boolean);
