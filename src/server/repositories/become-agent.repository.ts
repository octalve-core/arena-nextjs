import BecomeAgentModel from "../models/become-agent.model";
import { inSession } from "../lib/transaction";
import { byStore } from "../lib/data-store";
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

const mongoBecomeAgent: BecomeAgentRepository = {
	findById: (id: unknown) => BecomeAgentModel.findById(id),
	/** The person's own request for this level that nobody has answered yet. */
	findPendingFor: (user: unknown, privilege: string) =>
		BecomeAgentModel.findOne({ user, status: false, privilege }),
	/** An approved request that already holds this business name. */
	findApprovedByBusinessName: (businessName: string) =>
		BecomeAgentModel.findOne({
			businessName,
			status: true,
			statusText: "approved",
		}),
	create: async (data: object) => {
		const doc = new BecomeAgentModel(data);
		await doc.save();
		return doc;
	},
	/** Every request, with the person who made it, as the agent's list shows them. */
	listDetailed: () =>
		BecomeAgentModel.find().populate(
			"user",
			"email lastName firstName avatar privilege"
		),
	/** The request with the person who made it, as the agent's list shows it. */
	findDetailed: (id: unknown) =>
		BecomeAgentModel.findById(id).populate(
			"user",
			"email lastName firstName avatar privilege"
		),
	/**
	 * Answers a request only while it is still unanswered, and returns the request as it was, or null when
	 * somebody answered first. This is the claim: only the caller that gets a document back goes on to charge
	 * the fee (ISS-0025).
	 */
	respond: (
		id: unknown,
		statusText: "approved" | "declined",
		reason?: string
	) =>
		BecomeAgentModel.findOneAndUpdate(
			{ _id: id, status: false },
			{ status: true, statusText, ...(reason === undefined ? {} : { reason }) },
			inSession({ new: false })
		),
	/** Undoes an answer (a rollback after `respond` when the rest of the approval failed). */
	reopen: (id: unknown) =>
		BecomeAgentModel.findByIdAndUpdate(
			id,
			{ status: false, statusText: "pending" },
			inSession()
		),
};

export const becomeAgentRepository: BecomeAgentRepository = byStore({
	mongo: mongoBecomeAgent,
	postgres: postgresBecomeAgentRepository,
});
