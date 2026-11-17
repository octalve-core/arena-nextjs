/** The places wallet funding can come from. A provider with no payments yet is still a provider. */
export const FUNDING_PROVIDERS = [
	"monnify",
	"flutterwave",
	"paystack",
	"cebiz",
	"manual",
] as const;

export const isFundingProvider = (name: unknown): boolean =>
	typeof name === "string" &&
	(FUNDING_PROVIDERS as readonly string[]).includes(name.toLowerCase());
