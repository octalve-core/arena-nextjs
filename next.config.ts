import type { NextConfig } from "next";

// Existing deployments set REACT_APP_* variables. Accept them as a fallback so
// the same .env keeps working: NEXT_PUBLIC_X wins, REACT_APP_X is the fallback.
const legacyPublicEnv = Object.fromEntries(
	Object.keys(process.env)
		.filter(key => key.startsWith("REACT_APP_"))
		.filter(key => process.env[`NEXT_PUBLIC_${key.slice(10)}`] === undefined)
		.map(key => [
			`NEXT_PUBLIC_${key.slice("REACT_APP_".length)}`,
			process.env[key]!,
		])
);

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
		// helmet-equivalent defaults for pages. No CSP on purpose: the payment
		// widgets (Paystack/Flutterwave/Monnify) inject scripts and frames; see
		// docs/open-items.md.
		const pageHeaders = [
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
