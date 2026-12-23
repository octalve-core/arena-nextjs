/**
 * Has this transaction's money been taken from the person (and not given back)?
 *
 * A purchase the provider accepted but has not finished (answer code 400) is PENDING: the person was charged when
 * they bought it, and it is stored with `status: false` so nobody is told it succeeded. A purchase the provider
 * refused is also `status: false`, but the money was refunded. `status` therefore cannot say which: the
 * `charged` flag does. Transactions written before the flag existed answer by `status`, as they always did
 * (`status: true` was "charged").
 */
export const isCharged = (
	transaction?: { charged?: boolean | null; status?: boolean | null } | null
): boolean =>
	typeof transaction?.charged === "boolean"
		? transaction.charged
		: !!transaction?.status;

/**
 * Is the provider still being asked about this purchase? Until then its money is not settled by hand: the answer is
 * on its way (ISS-0070). The mark lapses by itself, so a purchase the app never finished can still be settled.
 */
export const isInFlight = (
	transaction?: { properties?: any } | null,
	now = Date.now()
): boolean => Number(transaction?.properties?.inFlightUntil) > now;
