/**
 * The priority notifications a signed-in person has not been shown yet (the "Be informed" pop-up). Derived from
 * the store every time, so it is empty as soon as nobody is signed in: the list used to be copied into component
 * state that survived signing out, and the next person to sign in on the same tab could be shown it.
 */
export const priorityNotices = (incoming: any, userId: unknown): any[] => {
	if (!userId || !Array.isArray(incoming)) return [];
	const me = String(userId);
	return incoming.filter(
		item =>
			item?.priority &&
			!(item?.isNotifiedTo ?? []).map((id: unknown) => String(id)).includes(me)
	);
};
