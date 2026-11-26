import { postgresContentRepository } from "./postgres/content";

/** What the content repository does, whichever database answers (tests/contracts/core-records.contract.ts). */
export interface ContentRepository {
	create(data: object): PromiseLike<unknown>;
	assign(id: unknown, ownerId: unknown): PromiseLike<any>;
	attach(
		id: unknown,
		owner: { reference: unknown; user: unknown }
	): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
}

export const contentRepository: ContentRepository = postgresContentRepository;
