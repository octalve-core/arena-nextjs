import crypto from "node:crypto";
import type { ApiRequest } from "../http/types";
import { sameSecret } from "./secret-gate";

/**
 * The exact text the sender signed: the raw JSON the adapter kept on `req.rawBody`. Re-serialising the parsed
 * body (what the legacy code did) only matches while key order and whitespace survive a round trip (ISS-0015).
 * Falls back to re-serialising only when there is no raw text (a non-JSON request, which then cannot match a
 * signature of the JSON anyway).
 */
export const rawBodyOf = (req: Pick<ApiRequest, "rawBody" | "body">): string =>
	typeof req.rawBody === "string"
		? req.rawBody
		: JSON.stringify(req.body ?? {});

/** Hex HMAC-SHA512 of `payload` under `secret`. */
export const hmacSha512 = (secret: string, payload: string): string =>
	crypto.createHmac("sha512", secret).update(payload).digest("hex");

/**
 * Is `given` (a signature header) equal to `expected`? Constant time, and FAIL CLOSED: a missing expected value
 * (secret not configured) or a missing header is never a match. The legacy checks were `expected !== given`, so
 * with the secret unset and no header, `undefined !== undefined` was false and the request passed (ISS-0024).
 */
export const signatureValid = (
	expected: string | undefined | null,
	given: string | string[] | undefined
): boolean => {
	if (!expected || typeof given !== "string" || !given) return false;
	return sameSecret(given, expected);
};
