/** "Last First", the order the agent's lists use everywhere; missing parts are skipped, never "undefined". */
export const personName = (
	person?: { firstName?: string; lastName?: string } | null
): string =>
	[person?.lastName, person?.firstName].filter(Boolean).join(" ").trim();

/**
 * The title of a page about one customer: "Bello Tunde's wallet history". The name comes from the loaded customer,
 * else from the `name` in the address (`Last_First`), and a page with neither says "Customer wallet history"
 * instead of "'s wallet history" (ISS-0075).
 */
export const customerTitle = (
	what: string,
	person?: { firstName?: string; lastName?: string } | null,
	nameInAddress?: string | null
): string => {
	const name =
		personName(person) ||
		(nameInAddress ?? "")
			.split("_")
			.filter(part => part && part !== "undefined")
			.join(" ");
	return name ? `${name}'s ${what}` : `Customer ${what}`;
};
