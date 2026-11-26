import { idOf } from "../ids";
import { exec } from "./exec";
import { recordOf } from "./values";
import type { CardRepository } from "../card.repository";

/** A saved card's security code is never part of its JSON (ISS-0050, defence in depth). */
const record = (row: any) =>
	recordOf(row, { userId: "user" }, ({ card_cvv: _cvv, ...json }) => json);

export const postgresCardRepository: CardRepository = {
	findByUser: async userId => {
		const user = idOf(userId);
		return user
			? (
					await exec().card.findMany({
						where: { userId: user },
						orderBy: [{ createdAt: "asc" }, { id: "asc" }],
					})
				).map(row => record(row)!)
			: [];
	},
	findOwned: async (userId, cardId) => {
		const userKey = idOf(userId);
		const id = idOf(cardId);
		return userKey && id
			? record(await exec().card.findFirst({ where: { id, userId: userKey } }))
			: null;
	},
	remove: async id => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(await exec().card.delete({ where: { id: key } }));
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
};
