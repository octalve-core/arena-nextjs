import moment from "moment";
import { inSession } from "./transaction";

/**
 * Which existing records count towards a serial: a person's, of one kind, since a moment (the last 24 hours, usually).
 * The same shape on both databases; a repository turns it into its own query.
 */
export interface SerialScope {
	user?: unknown;
	title?: string;
	type?: string;
	createdAt?: { $gte: string | Date };
}

/**
 * The next serial number in a category: `<category>|NN|<timestamp>`. Throws on failure (the legacy
 * `getSerialNo` answered the HTTP request from inside, and returned that response object as the "serial").
 * `query` narrows which existing records count (the user's last 24 hours, usually).
 */
export async function nextSerialNo(
	model: { find: (q: any, projection?: any, options?: any) => Promise<any[]> },
	category: string,
	scope?: SerialScope
): Promise<string> {
	const existing = await model.find(scope ?? {}, null, inSession());
	const serials = existing
		.filter(item => category === item.item_id.substring(0, category.length))
		.map(item =>
			Number(
				item.item_id.slice(category.length + 1, item.item_id.lastIndexOf("|"))
			)
		);
	const next = (serials.length === 0 ? 0 : Math.max(...serials)) + 1;
	const stamp = moment().format("YYYYMMDDHHmmssASSS");
	return `${category}|${next <= 9 ? `0${next}` : next}|${stamp}`;
}
