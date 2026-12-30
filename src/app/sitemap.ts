import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
	const site = process.env.NEXT_PUBLIC_SITE_URL;
	if (!site) return [];
	return ["/", "/login", "/register", "/terms", "/privacy"].map(path => ({
		url: `${site}${path}`,
		changeFrequency: "monthly",
		priority: path === "/" ? 1 : 0.5,
	}));
}
