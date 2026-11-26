import { postgresReferralRepository } from "./postgres/referral";

/** What the referral repository does, whichever database answers (tests/contracts/referral-bonus-repository.contract.ts). */
export interface ReferralRepository {
	page(
		referee: unknown,
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	create(user: unknown, referee: unknown): PromiseLike<any>;
	findByUser(userId: unknown): PromiseLike<any>;
}

export const referralRepository: ReferralRepository =
	postgresReferralRepository;
