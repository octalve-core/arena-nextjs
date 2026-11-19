import { devToolsEnabled } from "../../shared/dev-tools";
import { directDatabaseUrl, runtimeDatabaseUrl } from "./db-url";

/**
 * "Is this environment fit to take real money?": a check of the production environment variables, run before a
 * deploy (`pnpm preflight`). Pure (a function of the environment), so it is tested over the cases that matter.
 *
 * `fail` means do not go live; `warn` means go live only knowingly. A message names variables and never repeats a
 * value (a value can be a secret).
 */
export type PreflightLevel = "fail" | "warn" | "ok";
export interface PreflightCheck {
	id: string;
	level: PreflightLevel;
	message: string;
}
type Env = Record<string, string | undefined>;

const PLACEHOLDERS = new Set(["", "change-me", "changeme", "secret"]);
const has = (env: Env, name: string) => !!env[name]?.trim();
const all = (env: Env, names: string[]) => names.every(n => has(env, n));
const any = (env: Env, names: string[]) => names.some(n => has(env, n));

export const preflight = (env: Env): PreflightCheck[] => {
	const checks: PreflightCheck[] = [];
	const add = (id: string, level: PreflightLevel, message: string) =>
		checks.push({ id, level, message });

	// 1. the signing secret
	const secret = env.ACCESS_TOKEN_SECRET ?? "";
	if (PLACEHOLDERS.has(secret.toLowerCase()) || secret.length < 32)
		add(
			"secret",
			"fail",
			"ACCESS_TOKEN_SECRET must be a random value of at least 32 characters (openssl rand -hex 32); the API answers 500 until it is"
		);
	else add("secret", "ok", "ACCESS_TOKEN_SECRET is set and long enough");

	// 2. the database
	const url = env.MONGO_URL?.trim() ?? "";
	if (!url) add("database", "fail", "MONGO_URL is not set");
	else if (!/^mongodb(\+srv)?:\/\//.test(url))
		add(
			"database",
			"fail",
			"MONGO_URL must start with mongodb:// or mongodb+srv://"
		);
	else if (/(127\.0\.0\.1|localhost)/.test(url))
		add(
			"database",
			"fail",
			"MONGO_URL points at this machine: use the hosted database"
		);
	else if (url.startsWith("mongodb+srv://") || /replicaSet=/i.test(url))
		add("database", "ok", "MONGO_URL names a hosted database (a replica set)");
	else
		add(
			"database",
			"warn",
			"MONGO_URL does not say it is a replica set (mongodb+srv://, or replicaSet=...): changes to money need transactions, which a standalone server refuses"
		);

	// 2b. PostgreSQL (ADR 0015): optional until the last stage of the move, but an address that is given must be usable.
	// The messages are db-url.ts's: they name the variable and never repeat an address.
	if (has(env, "DATABASE_URL") || has(env, "DATABASE_URL_POOLED")) {
		let problem: string | null = null;
		try {
			if (has(env, "DATABASE_URL")) directDatabaseUrl(env);
			runtimeDatabaseUrl(env);
		} catch (error) {
			problem = (error as Error).message;
		}
		if (problem) add("postgres", "fail", problem);
		else if (!has(env, "DATABASE_URL"))
			add(
				"postgres",
				"warn",
				"DATABASE_URL_POOLED is set without DATABASE_URL: the migrations and the command line need the direct address. The app still runs on MongoDB (MONGO_URL) until the last stage of the PostgreSQL move, and does not read either"
			);
		else
			add(
				"postgres",
				"warn",
				"DATABASE_URL is a valid PostgreSQL address, but the app still runs on MongoDB (MONGO_URL) until the last stage of the PostgreSQL move (docs/postgres-migration.md): nothing reads it yet"
			);
	}

	// 3. nothing meant for development may be on
	if (devToolsEnabled(env))
		add(
			"dev-tools",
			"fail",
			"the dev tools are switched on: unset APP_ENV, DEV_TOOLS and DEV_TOOLS_TOKEN"
		);
	else add("dev-tools", "ok", "the dev tools are off");
	if (env.MAIL_TRANSPORT?.trim().toLowerCase() === "inbox")
		add(
			"mail-transport",
			"fail",
			"MAIL_TRANSPORT=inbox sends no mail: unset it"
		);
	if (any(env, ["DEV_USERNAME", "DEV_PASSWORD"]))
		add(
			"developer-login",
			"warn",
			"DEV_USERNAME / DEV_PASSWORD are set: they allow registering the agent through the API; unset them once the agent exists"
		);

	// 4. the public address
	const site = env.NEXT_PUBLIC_SITE_URL?.trim() ?? "";
	if (!site)
		add(
			"site-url",
			"fail",
			"NEXT_PUBLIC_SITE_URL is not set (links, sitemap, robots)"
		);
	else if (!/^https:\/\//.test(site))
		add("site-url", "fail", "NEXT_PUBLIC_SITE_URL must be an https:// address");
	else add("site-url", "ok", "NEXT_PUBLIC_SITE_URL is an https address");
	for (const name of ["DASHBOARD_ENDPOINT", "BACKEND_ENDPOINT"] as const) {
		const v = env[name]?.trim() ?? "";
		if (!v)
			add(
				name,
				"fail",
				`${name} is not set (e-mail links, and the server's own calls)`
			);
		else if (/localhost|127\.0\.0\.1/.test(v))
			add(
				name,
				"fail",
				`${name} points at this machine: use the site's address`
			);
	}

	// 5. money in: at least one way to fund a wallet, and each one complete
	const paystack = has(env, "PAYSTACK_KEY");
	const monnify = all(env, [
		"MONNIFY_API_KEY",
		"MONNIFY_SECRET_KEY",
		"MONNIFY_CONTRACT_CODE",
		"MONNIFY_API_ENDPOINT",
	]);
	const flutterwave = all(env, [
		"FLUTTERWAVE_SECRET_KEY",
		"FLUTTERWAVE_HASH_KEY",
	]);
	if (!paystack && !monnify && !flutterwave)
		add(
			"funding",
			"fail",
			"no way to fund a wallet is configured (Paystack, Monnify or Flutterwave)"
		);
	else
		add("funding", "ok", "at least one wallet funding provider is configured");
	if (
		any(env, [
			"MONNIFY_API_KEY",
			"MONNIFY_SECRET_KEY",
			"MONNIFY_CONTRACT_CODE",
			"MONNIFY_API_ENDPOINT",
		]) &&
		!monnify
	)
		add(
			"monnify",
			"fail",
			"Monnify is half configured: it needs MONNIFY_API_KEY, MONNIFY_SECRET_KEY, MONNIFY_CONTRACT_CODE and MONNIFY_API_ENDPOINT"
		);
	if (
		any(env, ["FLUTTERWAVE_SECRET_KEY", "FLUTTERWAVE_HASH_KEY"]) &&
		!flutterwave
	)
		add(
			"flutterwave",
			"fail",
			"Flutterwave is half configured: it needs FLUTTERWAVE_SECRET_KEY and FLUTTERWAVE_HASH_KEY (the webhook is checked with the hash)"
		);
	if (paystack && !has(env, "TEMP_PAYSTACK_KEY"))
		add(
			"paystack-bank",
			"warn",
			"TEMP_PAYSTACK_KEY is not set: adding a manual bank account (account-name lookup) will fail"
		);
	if (
		any(env, ["CEBIZ_API_KEY", "CEBIZ_ORGANISATION_ID"]) &&
		!has(env, "CEBIZ_WEBHOOK_SECRET")
	)
		add(
			"cebiz",
			"fail",
			"Cebiz is configured but CEBIZ_WEBHOOK_SECRET is not: its funding webhook answers 503 until it is set"
		);

	// 6. money out: the provider that sells airtime, data, TV and electricity
	if (!any(env, ["PROVIDER_API_KEY", "HONOURWORLD_API_KEY", "CEBIZ_API_KEY"]))
		add(
			"vtu",
			"fail",
			"no VTU provider is configured (PROVIDER_API_KEY, HONOURWORLD_API_KEY or CEBIZ_API_KEY): nothing can be sold"
		);
	else if (
		has(env, "PROVIDER_API_KEY") &&
		!all(env, ["PROVIDER_API_ENDPOINT", "PROVIDER_API_NAME"])
	)
		add(
			"vtu",
			"fail",
			"PROVIDER_API_KEY is set without PROVIDER_API_ENDPOINT and PROVIDER_API_NAME"
		);
	else add("vtu", "ok", "a VTU provider is configured");

	// 7. things that make the first week quieter
	if (!all(env, ["MAIL_USER", "MAIL_PASS"]))
		add(
			"mail",
			"fail",
			"MAIL_USER / MAIL_PASS are not set: registration and password-reset e-mails will not send"
		);
	if (!has(env, "SETUP_TOKEN") || (env.SETUP_TOKEN ?? "").trim().length < 12)
		add(
			"setup",
			"warn",
			"SETUP_TOKEN is not set (at least 12 characters): the first-run page is disabled, so create the agent another way"
		);
	if (!all(env, ["CLOUDINARY_NAME", "CLOUDINARY_KEY", "CLOUDINARY_SECRET"]))
		add(
			"uploads",
			"warn",
			"Cloudinary is not configured: profile pictures and education media cannot be uploaded"
		);
	if (!has(env, "TRUSTED_PROXY_HOPS"))
		add(
			"proxy",
			"warn",
			"TRUSTED_PROXY_HOPS is not set (default 1): set it to the number of proxies in front of the app, or every visitor may look like one address to the rate limiter"
		);
	if (Object.keys(env).some(name => name.startsWith("REACT_APP_")))
		add(
			"legacy-env",
			"warn",
			"REACT_APP_* variables are set: rename them to NEXT_PUBLIC_* (the fallback will be removed)"
		);

	return checks;
};

/** Do these checks allow going live? */
export const readyToGoLive = (checks: PreflightCheck[]): boolean =>
	!checks.some(c => c.level === "fail");
