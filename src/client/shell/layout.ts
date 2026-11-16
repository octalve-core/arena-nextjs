import { pageRegistry } from "./pageRegistry";

/** Top-level URL segments that only the signed-out (guest) site serves: login, register, about, setup... */
const guestOnly = new Set(
	Object.keys(pageRegistry)
		.filter(key => key.startsWith("guest/"))
		.map(key => key.split("/")[1])
		.filter(
			page => !pageRegistry[`portal/${page}`] && !pageRegistry[`agent/${page}`]
		)
);

/**
 * Does this URL get the dashboard chrome (sidebar and headers) for a signed-in visitor?
 * Every signed-in page does, except the home path and the guest-only pages (ISS-0021: the legacy rule was
 * `pathname === "/dashboard"`, so every other page had no menu at all).
 */
export function hasDashboardLayout(
	pathname: string,
	signedIn: boolean
): boolean {
	if (!signedIn) return false;
	const first = pathname.split("/").filter(Boolean)[0];
	if (!first) return false;
	return !guestOnly.has(first);
}

/** A readable name for the page, used as the (visually hidden) level-one heading of every app page. */
export function pageHeading(pathname: string): string {
	const words = pathname
		.split("/")
		.filter(Boolean)
		.map(part => part.replace(/[-_]+/g, " "));
	if (words.length === 0) return "Home";
	const text = words.join(": ");
	return text.charAt(0).toUpperCase() + text.slice(1);
}
