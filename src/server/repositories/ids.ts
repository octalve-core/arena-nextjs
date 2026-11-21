import { isId } from "../lib/new-id";

/**
 * The id a value stands for, or null when it is not one. A value read from a request can be an object
 * (`{"$ne": ""}`), and a value from a document can be an ObjectId: both give their text, and only a 24-character
 * lowercase hexadecimal text is an id. Anything else names nobody, so a lookup finds nothing and an update changes
 * nothing, on either database (ISS-0056: an object must never reach a query as an operator).
 */
export const idOf = (value: unknown): string | null => {
	if (typeof value === "string") return isId(value) ? value : null;
	if (value === null || typeof value !== "object") return null;
	const text = (value as { toString?: () => string }).toString?.();
	return typeof text === "string" && isId(text) ? text : null;
};
