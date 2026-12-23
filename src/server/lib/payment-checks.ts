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

/** Paystack's figures are in kobo. What it kept as its fee is not the person's: the wallet gets the rest. */
export const paystackNet = (payment: any): number =>
	(Number(payment?.amount) - (Number(payment?.fees) || 0)) / 100;

/**
 * A card payment above the agent's card funding maximum is not refused, because the money has already been paid: it
 * is recorded, and waits for the agent's approval. A wallet is never credited past the maximum without one.
 */
export const overCardLimit = (paid: unknown, usecase: any): boolean =>
	Number(paid) > Number(usecase?.cardFundingMax);

/**
 * The same, for Paystack. `requested_amount` is what the person set out to pay, before any fee Paystack adds on top
 * of it. A transfer into a dedicated account is not a card payment.
 */
export const paystackOverCardLimit = (payment: any, usecase: any): boolean =>
	payment?.channel !== "dedicated_nuban" &&
	overCardLimit(
		Math.max(
			Number(payment?.requested_amount || payment?.amount) / 100,
			paystackNet(payment)
		),
		usecase
	);

/** Marks a payment held for the limit, so that what waits with it (the referral bonus) is done on approval. */
export const markOverLimit = <T extends object>(
	payment: T,
	over: boolean
): T => (over ? { ...payment, heldOverLimit: true } : payment);

/** Monnify's words for a payment that brought money in. With a part or an over payment the wallet gets what arrived. */
const MONNIFY_RECEIVED = ["PAID", "OVERPAID", "PARTIALLY_PAID"];

/**
 * A signature says who sent an event, not that anyone paid: payouts, refunds, settlements and rejected payments come
 * to the same address. Only a collection that reports naira received may fund a wallet.
 */
export const monnifyReceived = (eventType: unknown, payment: any): boolean =>
	eventType === "SUCCESSFUL_TRANSACTION" &&
	MONNIFY_RECEIVED.includes(payment?.paymentStatus) &&
	payment?.currency === CURRENCY;
