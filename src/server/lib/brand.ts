/**
 * The deployment's display name: used in mail, and as the prefix of every serial number (`DATA|ARENA|TN|A|...`).
 * Was a hard-coded "HonourWorld" in mail, and the literal text "undefined" in serial numbers, when nothing was set.
 */
export const brandName = (
	env: Record<string, string | undefined> = process.env
): string =>
	env.AGENT_ACCOUNT_NAME?.trim() ||
	env.NEXT_PUBLIC_AGENT_NAME?.trim() ||
	"Data Arena";

/** `DATA|ARENA|<suffix>`: the brand upper-cased with spaces as `|`, as the legacy serial numbers were built. */
export const serialPrefix = (suffix: string): string =>
	`${brandName().toUpperCase().split(" ").join("|")}|${suffix}`;
