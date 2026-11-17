import type { NextConfig } from "next";
import { cspHeaders } from "./src/shared/csp";
import { legacyEnvWarning, mapLegacyPublicEnv } from "./src/shared/legacy-env";

// Existing deployments set REACT_APP_* variables. Accept them as a fallback so the same .env keeps working
// (NEXT_PUBLIC_X wins, REACT_APP_X is the fallback), and say so at build time: the fallback has an end (ADR 0008).
const { mapped: legacyPublicEnv, legacyNames } = mapLegacyPublicEnv(
	process.env
);
if (legacyNames.length > 0 && !process.env.__ARENA_LEGACY_ENV_WARNED) {
	process.env.__ARENA_LEGACY_ENV_WARNED = "1"; // Next loads this file in several processes: warn once
	console.warn(legacyEnvWarning(legacyNames));
}

const nextConfig: NextConfig = {
	// The legacy app (CRA, no StrictMode) is not written for double-invoked
	// effects: they would fire payment/auth calls twice in development.
	reactStrictMode: false,
	poweredByHeader: false,
	env: legacyPublicEnv,
	turbopack: { root: __dirname },
	// Node-only packages must not be bundled into the server build.
	serverExternalPackages: [
		"mongoose",
		"mongodb",
		"bcryptjs",
		"nodemailer",
		"cloudinary",
		"flutterwave-node-v3",
		"node-device-detector",
	],
	// Email templates are read from disk at runtime; make sure they ship.
	outputFileTracingIncludes: {
		"/api/**": ["./src/server/views/**/*"],
	},
	async headers() {
		// helmet-equivalent defaults for pages, and the Content-Security-Policy with the payment providers'
		// hosts allow-listed (src/shared/csp.ts; CSP_MODE=report-only by default, enforce, or off).
		const pageHeaders = [
			...cspHeaders(process.env),
			{ key: "X-Content-Type-Options", value: "nosniff" },
			{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
			{ key: "X-Frame-Options", value: "SAMEORIGIN" },
			{
				key: "Permissions-Policy",
				value: "camera=(), microphone=(), geolocation=()",
			},
			...(process.env.NODE_ENV === "production"
				? [
						{
							key: "Strict-Transport-Security",
							value: "max-age=15552000; includeSubDomains",
						},
					]
				: []),
		];
		return [
			{ source: "/((?!api/).*)", headers: pageHeaders },
			{
				source: "/api/:path*",
				headers: [
					{ key: "X-Content-Type-Options", value: "nosniff" },
					{ key: "Cache-Control", value: "no-store" },
				],
			},
		];
	},
};

export default nextConfig;
