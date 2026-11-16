import BonusModel from "../models/bonus.model";
import { inSession } from "../lib/transaction";

export const bonusRepository = {
	create: async (data: object) => {
		const doc = new BonusModel(data);
		await doc.save(inSession());
		return doc;
	},
};
