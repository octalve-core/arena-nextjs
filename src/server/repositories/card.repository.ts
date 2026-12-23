import { postgresCardRepository } from "./postgres/card";

/** Cards a customer saved for paying again. */
export interface CardRepository {
	findByUser(userId: unknown): PromiseLike<any[]>;
	/** The card, only when it is this person's. */
	findOwned(userId: unknown, cardId: unknown): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
}

export const cardRepository: CardRepository = postgresCardRepository;
