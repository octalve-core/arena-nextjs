import BonusModel from "../models/bonus.model";
import { inSession } from "../lib/transaction";
import { paged } from "./paging";

export const bonusRepository = {
	create: async (data: object) => {
		const doc = new BonusModel(data);
		await doc.save(inSession());
		return doc;
	},
	/** One page of bonuses given in a domain, newest first, with who gave and who received, and how many there are. */
	pageOfDomain: async (
		domain: string,
		requestQuery: Record<string, unknown> | undefined
	) => {
		const find = { domain };
		const data = await paged(
			BonusModel.find(find),
			requestQuery,
			"-createdAt"
		).populate(
			"user recipients",
			"firstName lastName email telephone wallet avatar privilege isAdmin"
		);
		return { data, total: await BonusModel.countDocuments(find) };
	},
};
