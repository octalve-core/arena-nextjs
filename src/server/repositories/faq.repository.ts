import { postgresFaqRepository } from "./postgres/faq";

/** The questions and answers shown on the help page. */
export interface FaqRepository {
	list(): PromiseLike<any[]>;
	findById(id: unknown): PromiseLike<any>;
	/** A new entry, not saved yet (the caller keeps it, so it can be removed if something goes wrong after the save). */
	build(data: object): any;
	save(doc: any): PromiseLike<unknown>;
	update(id: unknown, patch: object): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
}

export const faqRepository: FaqRepository = postgresFaqRepository;
