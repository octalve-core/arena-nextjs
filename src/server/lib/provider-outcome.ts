// Did the provider certainly NOT take an order whose request failed? Only then is the money given back at once
// (ISS-0069). A lost connection, a timeout or a server or gateway error says nothing about what happened at the
// other end: the purchase stays PENDING until the provider or the agent settles it.

/** Failures that happen before anything is sent: no address, no connection, or no connection worth trusting. */
const NEVER_SENT = new Set([
	"ERR_INVALID_URL",
	"ENOTFOUND",
	"EAI_AGAIN",
	"ECONNREFUSED",
	"ENETUNREACH",
	"EHOSTUNREACH",
	"CERT_HAS_EXPIRED",
	"DEPTH_ZERO_SELF_SIGNED_CERT",
	"SELF_SIGNED_CERT_IN_CHAIN",
	"UNABLE_TO_VERIFY_LEAF_SIGNATURE",
	"ERR_TLS_CERT_ALTNAME_INVALID",
]);

/** 408 (the request arrived late or incomplete) and 409 (already seen) do not say the order was not taken. */
const UNCLEAR = new Set([408, 409]);

export function providerRefused(error: unknown): boolean {
	const failure = error as
		{ code?: string; response?: { status?: number } } | undefined;
	const status = Number(failure?.response?.status);
	if (status) return status >= 400 && status < 500 && !UNCLEAR.has(status);
	return NEVER_SENT.has(String(failure?.code));
}
