import ConversionNumber from "../models/conversion-number.model";

/** The numbers (and payout percentages) customers send airtime to, one per network. */
export const conversionNumberRepository = {
	findByNetwork: (network: string) =>
		ConversionNumber.findOne({ network: network?.toUpperCase() }),
};
