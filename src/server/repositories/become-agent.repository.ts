import { postgresBecomeAgentRepository } from "./postgres/become-agent";

/** Requests to become a reseller or top user. */
/** What the become-agent repository does, whichever database answers. */
export interface BecomeAgentRepository {
	findById(id: unknown): PromiseLike<any>;
	findPendingFor(user: unknown, privilege: string): PromiseLike<any>;
	findApprovedByBusinessName(businessName: string): PromiseLike<any>;
	create(data: object): PromiseLike<any>;
	listDetailed(): PromiseLike<any[]>;
	findDetailed(id: unknown): PromiseLike<any>;
	respond(
		id: unknown,
		statusText: "approved" | "declined",
		reason?: string
	): PromiseLike<any>;
	reopen(id: unknown): PromiseLike<any>;
}

export const becomeAgentRepository: BecomeAgentRepository =
	postgresBecomeAgentRepository;
