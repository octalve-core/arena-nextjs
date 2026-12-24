// Which page a `/page/id/step` address means: the name it has in the page registry, under `agent/`, `portal/` or
// `guest/`. An `id` is either a fixed sub-page (`/users/upgrade`) or a value for the `[id]` page.

// a Map, so that an address like `/constructor/x` finds nothing
const SUB_PAGES = new Map<string, string[]>([
	["users", ["agents", "upgrade"]],
	["transactions", ["add"]],
	[
		"products",
		[
			"airtime",
			"data",
			"tv-subscriptions",
			"airtime_pin",
			"education",
			"electricity-bills",
		],
	],
	["controls", ["bills", "tv-subscriptions", "bonus", "manual"]],
	["administration", ["admins", "employees", "billers"]],
	[
		"wallets",
		[
			"bonus",
			"manual",
			"referral",
			"bonus-data",
			"give-bonus",
			"commissions",
			"my-wallet",
			"provider",
			"manage-transactions",
			"find-transactions",
			"manage-wallet",
			"wallet-funding",
		],
	],
]);

export const pageNameFor = (
	page?: string,
	id?: string,
	step?: string
): string => {
	if (step) return `${page}/${id}/[id]`;
	if (!id) return `${page}`;
	return SUB_PAGES.get(String(page))?.includes(id)
		? `${page}/${id}`
		: `${page}/[id]`;
};

/**
 * A page that exists only for signed-in people: somebody signed out is asked to sign in there, instead of being told
 * the page is missing (ISS-0074).
 */
export const isMembersPage = (
	registry: Record<string, unknown>,
	pageName: string
): boolean =>
	!registry[`guest/${pageName}`] &&
	Boolean(registry[`agent/${pageName}`] || registry[`portal/${pageName}`]);
