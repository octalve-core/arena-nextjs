import { devToolsAccess } from "../../shared/dev-tools";

/** A setup token shorter than this is refused outright: it guards ownership of the whole site. */
export const SETUP_TOKEN_MIN = 12;

/**
 * Who may run the first-run setup (creating the site's first agent). ONE decision, fail closed (ADR 0012):
 *  - `token`    `SETUP_TOKEN` is set (>= 12 chars): the owner types it into the wizard.
 *  - `open`     no token, but this is a developer machine (the dev tools are `open`): no token needed.
 *  - `disabled` everything else, including a too-short token: the wizard refuses and says why.
 * First come must not mean first served on a fresh production deploy: whoever completed setup would own it.
 */
export type SetupAccess =
	| { kind: "token"; token: string }
	| { kind: "open" }
	| { kind: "disabled"; reason: "no-token" | "token-too-short" };

export function setupAccess(
	env: Record<string, string | undefined> = process.env
): SetupAccess {
	const token = env.SETUP_TOKEN?.trim();
	if (token)
		return token.length >= SETUP_TOKEN_MIN
			? { kind: "token", token }
			: { kind: "disabled", reason: "token-too-short" };
	return devToolsAccess(env).kind === "open"
		? { kind: "open" }
		: { kind: "disabled", reason: "no-token" };
}
