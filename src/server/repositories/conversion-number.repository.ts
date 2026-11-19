import ConversionNumber from "../models/conversion-number.model";

/** The numbers (and payout percentages) customers send airtime to, one per network. */
export const conversionNumberRepository = {
	findByNetwork: (network: string) =>
		ConversionNumber.findOne({ network: network?.toUpperCase() }),
	findById: (id: unknown) => ConversionNumber.findById(id),
	/** A new number, not saved yet (the caller keeps it, so it can be cleaned up if something goes wrong after the save). */
	build: (data: object) => new ConversionNumber(data),
	save: (doc: { save: () => Promise<unknown> }) => doc.save(),
	remove: (id: unknown) => ConversionNumber.findByIdAndDelete(id),
	update: (id: unknown, patch: object) =>
		ConversionNumber.findByIdAndUpdate(id, patch, { new: true }),
	/** Every number, without who added it. */
	listPublic: () => ConversionNumber.find({}).select("-user"),
};
