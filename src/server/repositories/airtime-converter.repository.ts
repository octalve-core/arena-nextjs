import AirtimeConverter from "../models/airtime-converter.model";
import { inSession } from "../lib/transaction";
import { nextSerialNo, type SerialScope } from "../lib/serial";
import { paged } from "./paging";
import { byStore } from "../lib/data-store";
import { postgresAirtimeConverterRepository } from "./postgres/airtime-converter";

/** What the screens show about the person who asked (never the whole record: ISS-0050). */
const REQUESTER = "avatar lastName firstName email telephone";

/** What the airtime-converter repository does, whichever database answers. */
export interface AirtimeConverterRepository {
	findById(id: unknown): PromiseLike<any>;
	build(data: object): any;
	save(doc: any): PromiseLike<unknown>;
	remove(id: unknown): PromiseLike<any>;
	nextSerial(category: string, scope?: SerialScope): PromiseLike<string>;
	pageOf(
		criteria: { user?: unknown },
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	decline(id: unknown, reason: unknown): PromiseLike<any>;
	findDetailed(id: unknown): PromiseLike<any>;
	complete(id: unknown): PromiseLike<any>;
	reopen(id: unknown, statusText: string): PromiseLike<any>;
}

/** Airtime-to-cash conversion requests. */
const mongoAirtimeConverterRepository: AirtimeConverterRepository = {
	findById: (id: unknown) => AirtimeConverter.findById(id),
	/** A new conversion request, not saved yet (the caller keeps it, so it can be removed if something goes wrong after the save). */
	build: (data: object) => new AirtimeConverter(data),
	save: (doc: any) => doc.save(),
	remove: (id: unknown) => AirtimeConverter.findByIdAndDelete(id),
	/** The next serial number in a category, counting the matching earlier requests (the person's last 24 hours, usually). */
	nextSerial: (category: string, scope?: SerialScope) =>
		nextSerialNo(AirtimeConverter as any, category, scope),
	/** A page of conversions (all, or one person's), newest first, with who asked, and how many in all. */
	pageOf: async (
		criteria: { user?: unknown },
		requestQuery: Record<string, unknown> | undefined
	) => {
		const find = criteria.user === undefined ? {} : { user: criteria.user };
		const data = await paged(
			AirtimeConverter.find(find),
			requestQuery,
			"-createdAt"
		).populate("user", REQUESTER);
		const total = await AirtimeConverter.countDocuments(find);
		return { data, total };
	},
	/** Marks a conversion declined, with the agent's reason. */
	decline: (id: unknown, reason: unknown) =>
		AirtimeConverter.findByIdAndUpdate(
			id,
			{ status: false, statusText: "declined", reason },
			{ new: true }
		),
	/** The conversion with the person who asked, as the agent's list shows it. */
	findDetailed: (id: unknown) =>
		AirtimeConverter.findById(id).populate("user", REQUESTER),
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

export const airtimeConverterRepository: AirtimeConverterRepository = byStore({
	mongo: mongoAirtimeConverterRepository,
	postgres: postgresAirtimeConverterRepository,
});
