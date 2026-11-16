import AirtimeConverter from "../models/airtime-converter.model";
import { inSession } from "../lib/transaction";

/** Airtime-to-cash conversion requests. */
export const airtimeConverterRepository = {
	findById: (id: unknown) => AirtimeConverter.findById(id),
	/** The conversion with the person who asked, as the agent's list shows it. */
	findDetailed: (id: unknown) => AirtimeConverter.findById(id).populate("user"),
	/**
	 * Marks a conversion delivered only while it is not completed yet, and returns it as it was, or null when
	 * somebody completed it first. This is the claim: only the caller that gets a document back pays out
	 * (ISS-0025).
	 */
	complete: (id: unknown) =>
		AirtimeConverter.findOneAndUpdate(
			{ _id: id, status: false },
			{ status: true, statusText: "delivered" },
			inSession({ new: false })
		),
	/** Undoes `complete` when the payout failed, restoring the state the claim saw. */
	reopen: (id: unknown, statusText: string) =>
		AirtimeConverter.findByIdAndUpdate(
			id,
			{ status: false, statusText },
			inSession()
		),
};
