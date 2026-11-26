import { postgresContactRepository } from "./postgres/contact";

/** The messages visitors send through the contact form. */
export interface ContactRepository {
	create(data: {
		fullname: string;
		email: string;
		message: string;
	}): PromiseLike<any>;
	/** A page of messages, newest first, and how many there are in all. */
	page(
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
}

export const contactRepository: ContactRepository = postgresContactRepository;
