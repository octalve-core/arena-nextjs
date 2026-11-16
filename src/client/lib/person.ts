/** "Last First", the order the agent's lists use everywhere; missing parts are skipped, never "undefined". */
export const personName = (
	person?: { firstName?: string; lastName?: string } | null
): string =>
	[person?.lastName, person?.firstName].filter(Boolean).join(" ").trim();
