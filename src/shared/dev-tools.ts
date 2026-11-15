// The ONE gate for every development affordance: the dev e-mail inbox, and any later "mock" helper. A pure
// function of the environment, unit-tested over the whole matrix, and FAIL CLOSED: anything unrecognised
// means production, where none of this exists. (ADR 0011)
//
// Why not `NODE_ENV`: `next start` forces NODE_ENV=production, so a staging or walkthrough build cannot be told
// apart from production by it. Why not "VERCEL_ENV !== production": that is TRUE on every host that is not
// Vercel, including a self-hosted production install, which would then open the tools.

export type AppEnv = "development" | "staging" | "production";
type Env = Record<string, string | undefined>;

/**
 * Which kind of deployment this is. `APP_ENV` says so explicitly (case-insensitive); any other non-empty value
 * is a typo and means production. With no `APP_ENV`, `NODE_ENV=production` means production and `next dev`
 * means development. `VERCEL_ENV=production` always wins.
 */
export function appEnv(env: Env = process.env): AppEnv {
	if (env.VERCEL_ENV === "production") return "production";
	const raw = env.APP_ENV?.trim().toLowerCase();
	if (raw)
		return raw === "development" || raw === "staging" || raw === "production"
			? raw
			: "production";
	return env.NODE_ENV === "production" ? "production" : "development";
}

/**
 * What a visitor needs to use the dev tools, as ONE decision (so "no token needed" can never be mistaken for
 * "no token configured"):
 *  - `off`   production always (not with `DEV_TOOLS=true`, not with a token); staging unless `DEV_TOOLS=true`
 *            AND a non-empty `DEV_TOOLS_TOKEN`; development with `DEV_TOOLS=false`.
 *  - `open`  development (your own machine): on by default, no token.
 *  - `token` staging, switched on: reachable by other people, so the shared secret must be presented.
 */
export type DevToolsAccess =
	{ kind: "off" } | { kind: "open" } | { kind: "token"; token: string };

export function devToolsAccess(env: Env = process.env): DevToolsAccess {
	const kind = appEnv(env);
	if (kind === "production") return { kind: "off" };
	if (kind === "staging") {
		const token = env.DEV_TOOLS_TOKEN?.trim();
		return env.DEV_TOOLS === "true" && token
			? { kind: "token", token }
			: { kind: "off" };
	}
	return env.DEV_TOOLS === "false" ? { kind: "off" } : { kind: "open" };
}

/** Are the dev tools available at all? */
export const devToolsEnabled = (env: Env = process.env): boolean =>
	devToolsAccess(env).kind !== "off";
