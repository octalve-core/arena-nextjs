import type { MetadataRoute } from "next";

// Only the landing and public auth pages are worth indexing; the API and
// signed-in areas are not.
export default function robots(): MetadataRoute.Robots {
	const site = process.env.NEXT_PUBLIC_SITE_URL;
	return {
		rules: {
			userAgent: "*",
			allow: ["/", "/login", "/register", "/terms", "/privacy"],
			disallow: [
				"/api/",
				"/dashboard",
				"/wallets",
				"/transactions",
				"/settings",
			],
		},
		sitemap: site ? `${site}/sitemap.xml` : undefined,
	};
}
