// Content-Security-Policy for pages. The payment widgets (Paystack, Flutterwave, Monnify) load their own scripts
// and open their own frames and connections, so each provider's hosts are listed here by name: anything else the
// page tries to load is a violation. Pure (a function of the environment), so the policy is tested as text.
//
// `CSP_MODE`: `report-only` (default: the browser reports what it WOULD block, and blocks nothing), `enforce`
// (blocks), `off`. It is read when the app is built, like the NEXT_PUBLIC_* values.
// Inline scripts and styles stay allowed ('unsafe-inline'): Next.js writes inline bootstrap scripts and the
// client library writes inline styles. The policy still closes every other origin, plugins, <base>, and framing.

export type CspMode = "off" | "report-only" | "enforce";
type Env = Record<string, string | undefined>;

export const cspMode = (env: Env = process.env): CspMode => {
	const raw = env.CSP_MODE?.trim().toLowerCase();
	return raw === "off" || raw === "enforce" ? raw : "report-only";
};

/** The hosts each payment provider's widget uses. */
export const PROVIDER_HOSTS = {
	paystack: [
		"https://js.paystack.co",
		"https://checkout.paystack.com",
		"https://api.paystack.co",
	],
	flutterwave: [
		"https://checkout.flutterwave.com",
		"https://api.flutterwave.com",
	],
	monnify: ["https://sdk.monnify.com", "https://api.monnify.com"],
} as const;

const providerHosts = Object.values(PROVIDER_HOSTS).flat();

/** The origin of `NEXT_PUBLIC_BASE_URL` when the UI is told to call an API on another origin. */
const apiOrigin = (env: Env): string[] => {
	const base = env.NEXT_PUBLIC_BASE_URL?.trim();
	if (!base) return [];
	try {
		return [new URL(base).origin];
	} catch {
		return [];
	}
};

export const REPORT_PATH = "/api/csp-report";

export const buildCsp = (env: Env = process.env): string => {
	const dev = env.NODE_ENV !== "production";
	const directives: Record<string, string[]> = {
		"default-src": ["'self'"],
		"script-src": [
			"'self'",
			"'unsafe-inline'",
			...(dev ? ["'unsafe-eval'"] : []),
			...providerHosts,
			"https://unpkg.com", // the ionicons module the alternative landing page loads
		],
		"style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
		"font-src": ["'self'", "data:", "https://fonts.gstatic.com"],
		// pictures come from Cloudinary and from whatever address the agent configures for the logo
		"img-src": ["'self'", "data:", "blob:", "https:"],
		"media-src": ["'self'", "blob:", "https:"],
		"connect-src": [
			"'self'",
			...apiOrigin(env),
			...providerHosts,
			"https://api.cloudinary.com",
			"https://unpkg.com",
			// the pages fetch the Google Fonts stylesheets themselves (the walkthrough's report-only run showed 488)
			"https://fonts.googleapis.com",
			"https://fonts.gstatic.com",
		],
		"frame-src": [
			"'self'",
			...providerHosts,
			"https://www.google.com", // the map on the contact page
		],
		"frame-ancestors": ["'self'"], // the same promise as X-Frame-Options: SAMEORIGIN
		"object-src": ["'none'"],
		"base-uri": ["'self'"],
		"form-action": ["'self'"],
		"report-uri": [REPORT_PATH],
		"report-to": ["csp"],
	};
	return Object.entries(directives)
		.map(([name, values]) => `${name} ${values.join(" ")}`)
		.join("; ");
};

/** The response headers for pages, or none when the policy is off. */
export const cspHeaders = (
	env: Env = process.env
): { key: string; value: string }[] => {
	const mode = cspMode(env);
	if (mode === "off") return [];
	return [
		{
			key:
				mode === "enforce"
					? "Content-Security-Policy"
					: "Content-Security-Policy-Report-Only",
			value: buildCsp(env),
		},
		{ key: "Reporting-Endpoints", value: `csp="${REPORT_PATH}"` },
	];
};
