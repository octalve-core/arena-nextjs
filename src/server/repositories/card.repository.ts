import CardModel from "../models/card.model";

/** Cards a customer saved for paying again. */
export const cardRepository = {
	findByUser: (userId: unknown) => CardModel.find({ user: userId }),
	/** The card, only when it is this person's. */
	findOwned: (userId: unknown, cardId: unknown) =>
		CardModel.findOne({ user: userId, _id: cardId }),
	remove: (id: unknown) => CardModel.findByIdAndDelete(id),
};
