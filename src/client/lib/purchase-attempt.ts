// One purchase, one Idempotency-Key (ISS-0071). The server answers a repeated key from its records instead of
// buying again. The key is kept while nobody knows how the request ended (no answer, a gateway error, still being
// processed), so pressing "buy" again asks about the SAME purchase. Any clear answer ends the attempt, and the next
// purchase gets a new key.

const STORE = "purchase-attempts";
/** How long an unanswered attempt is remembered: after that, the same purchase again is a new one. */
export const ATTEMPT_KEPT_MS = 10 * 60 * 1000;

type Attempts = Record<string, { key: string; at: number }>;

// sessionStorage, so that reloading the page after a lost connection does not forget the attempt; memory when the
// browser has none to give.
let inMemory: Attempts = {};

const read = (): Attempts => {
	try {
		return JSON.parse(window.sessionStorage.getItem(STORE) || "{}");
	} catch {
		return inMemory;
	}
};

const write = (attempts: Attempts) => {
	inMemory = attempts;
	try {
		window.sessionStorage.setItem(STORE, JSON.stringify(attempts));
	} catch {
		// kept in memory only
	}
};

/** 32 hex characters; `getRandomValues` also works on a page served over plain HTTP, where `randomUUID` does not. */
const newKey = () =>
	Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), byte =>
		byte.toString(16).padStart(2, "0")
	).join("");

/** Which purchase this is: the product and what was asked for. The PIN is left out: it is never kept, even hashed. */
function fingerprint(type: string, data: Record<string, unknown>): string {
	const text = JSON.stringify([
		type,
		Object.keys(data)
			.filter(name => name !== "pin")
			.sort()
			.map(name => [name, data[name]]),
	]);
	// FNV-1a: a short name for the entry, not a secret
	let hash = 0x811c9dc5;
	for (let i = 0; i < text.length; i++)
		hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
	return `${type}:${text.length}:${hash.toString(16)}`;
}

/** The key to send with this purchase, and how to say that the attempt is over. */
export function purchaseAttempt(
	type: string,
	data: Record<string, unknown> = {},
	now = Date.now()
) {
	const name = fingerprint(type, data);
	const attempts = Object.fromEntries(
		Object.entries(read()).filter(
			([, attempt]) => now - attempt.at < ATTEMPT_KEPT_MS
		)
	);
	const attempt = attempts[name] ?? { key: newKey(), at: now };
	write({ ...attempts, [name]: attempt });
	return {
		key: attempt.key,
		end: () => {
			const { [name]: _ended, ...rest } = read();
			write(rest);
		},
	};
}

/** True when the request may still be carried out, or may already have been: no answer that settles it. */
export function outcomeUnknown(error: any): boolean {
	const status = error?.response?.status;
	if (!status) return true;
	if ([502, 503, 504].includes(status)) return true;
	// the server's own "that one is still being processed"
	return (
		status === 409 &&
		error?.response?.data?.error?.[0]?.param === "idempotency_key"
	);
}
