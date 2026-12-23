import { postgresBonusRepository } from "./postgres/bonus";

/** What the bonus repository does, whichever database answers. */
export interface BonusRepository {
	create(data: object): PromiseLike<any>;
	pageOfDomain(
		domain: string,
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
}

export const bonusRepository: BonusRepository = postgresBonusRepository;
