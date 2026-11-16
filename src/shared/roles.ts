/**
 * Who may see everyone's records rather than only their own. The first agent is created with `isAdmin: false`
 * (administrators are a separate, later thing), so asking `isAdmin` alone left the owner without the screens
 * that exist for them.
 */
export const seesAllRecords = (
	user?: { privilege?: string; isAdmin?: boolean } | null
): boolean => !!user && (user.privilege === "agent" || user.isAdmin === true);
