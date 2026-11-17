/**
 * Where Paystack lives. Production uses the real service; a test or demo
 * environment can point PAYSTACK_API_ENDPOINT at a stand-in so no call leaves
 * the machine.
 */
export const paystackBaseUrl = (): string =>
	process.env.PAYSTACK_API_ENDPOINT || "https://api.paystack.co";
