/**
 * A card payment may fund a wallet only when it is the signed-in person's own payment, in naira. The browser's
 * widgets send the account's e-mail address and NGN to every gateway, so anything else is somebody else's payment or
 * one whose figures are not naira.
 */
export const CURRENCY = "NGN";

/**
 * Letters, digits, "-", ".", "=" and "_": what Paystack allows, and what the app makes. The reference becomes part of
 * an address that is asked with the merchant's secret key, so it must never be able to be a path.
 */
export const PAYSTACK_REFERENCE = /^(?!\.+$)[A-Za-z0-9._=-]{1,100}$/;

const address = (value: unknown): string =>
	typeof value === "string" ? value.trim().toLowerCase() : "";

/** Flutterwave's test mode puts its own prefix in front of the payer's address; believed only with a test key. */
export const flutterwavePayer = (email: unknown): string =>
	process.env.FLUTTERWAVE_SECRET_KEY?.startsWith("FLWSECK_TEST")
		? address(email).replace(/^ravesb_[a-z0-9]+_/, "")
		: address(email);

export const samePerson = (paidBy: unknown, account: unknown): boolean =>
	address(paidBy) !== "" && address(paidBy) === address(account);
