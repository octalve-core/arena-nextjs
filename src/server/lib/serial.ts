import moment from "moment";
import { inSession } from "./transaction";

/**
 * The next serial number in a category: `<category>|NN|<timestamp>`. Throws on failure (the legacy
 * `getSerialNo` answered the HTTP request from inside, and returned that response object as the "serial").
 * `query` narrows which existing records count (the user's last 24 hours, usually).
 */
export async function nextSerialNo(
	model: { find: (q: any, projection?: any, options?: any) => Promise<any[]> },
	category: string,
	query?: object
): Promise<string> {
	const existing = await model.find(query ?? {}, null, inSession());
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
