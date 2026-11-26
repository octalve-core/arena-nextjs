import ConversionNumber from "../models/conversion-number.model";
import { byStore } from "../lib/data-store";
import { postgresConversionNumberRepository } from "./postgres/conversion-number";

/** What the conversion-number repository does, whichever database answers. */
export interface ConversionNumberRepository {
	findByNetwork(network: string): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	build(data: object): any;
	save(doc: any): PromiseLike<unknown>;
	remove(id: unknown): PromiseLike<any>;
	update(id: unknown, patch: object): PromiseLike<any>;
	listPublic(): PromiseLike<any[]>;
}

/** The numbers (and payout percentages) customers send airtime to, one per network. */
const mongoConversionNumberRepository: ConversionNumberRepository = {
	findByNetwork: (network: string) =>
		ConversionNumber.findOne({ network: network?.toUpperCase() }),
	findById: (id: unknown) => ConversionNumber.findById(id),
	/** A new number, not saved yet (the caller keeps it, so it can be cleaned up if something goes wrong after the save). */
	build: (data: object) => new ConversionNumber(data),
	save: (doc: any) => doc.save(),
	remove: (id: unknown) => ConversionNumber.findByIdAndDelete(id),
	update: (id: unknown, patch: object) =>
		ConversionNumber.findByIdAndUpdate(id, patch, { new: true }),
	/** Every number, without who added it. */
	listPublic: () => ConversionNumber.find({}).select("-user"),
};

export const conversionNumberRepository: ConversionNumberRepository = byStore({
	mongo: mongoConversionNumberRepository,
	postgres: postgresConversionNumberRepository,
});
