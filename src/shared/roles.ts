/**
 * Who may see everyone's records rather than only their own. The first agent is created with `isAdmin: false`
 * (administrators are a separate, later thing), so asking `isAdmin` alone left the owner without the screens
 * that exist for them.
 */
export const seesAllRecords = (
	user?: { privilege?: string; isAdmin?: boolean } | null
): boolean => !!user && (user.privilege === "agent" || user.isAdmin === true);

/**
 * An account that cannot be deleted from the app: the agent (the owner and any other agent) and the super admin,
 * whether or not the account is flagged `isAdmin`. The guard used to require both, and the first agent is not
 * flagged, so another agent could delete the owner.
 */
export const isProtectedAccount = (
	user?: { privilege?: string; isAdmin?: boolean } | null
): boolean =>
	!!user && (user.privilege === "agent" || user.privilege === "superadmin");

/**
 * The transactions the dashboard counts for "today": everyone's for someone who sees all records, only the
 * person's own for anyone else. The domain is "live" or "test".
 */
export const todaysSalesFilter = (
	user:
		{ _id?: unknown; privilege?: string; isAdmin?: boolean } | null | undefined,
	domain: string,
	since: string
) => ({
	domain,
	status: true,
	...(seesAllRecords(user) ? {} : { user: user?._id }),
	createdAt: { $gte: since },
	code: 200,
});
