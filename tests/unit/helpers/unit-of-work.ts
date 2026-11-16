import { AsyncLocalStorage } from "node:async_hooks";
import { vi } from "vitest";

// Unit tests have no database, so `inTransaction` (src/server/lib/transaction.ts) is replaced for every unit
// test: the work runs, and if it throws, the in-memory collections a test registered are put back as they were.
// That is what a real unit of work promises (kept together or not at all); that MongoDB keeps the promise is
// tested against a real replica set in tests/integration/unit-of-work.test.ts.

interface Registered {
	state: Record<string, any>;
	keys: string[];
}
const slot = globalThis as unknown as { __unitOfWorkEmulation?: Registered };

/** Names the in-memory collections (keys of the test's state object) that a failed unit of work must restore. */
export function emulateUnitOfWork<T extends Record<string, any>>(
	state: T,
	keys: (keyof T & string)[]
) {
	slot.__unitOfWorkEmulation = { state, keys };
}

const copy = (value: any): any => {
	if (Array.isArray(value)) return value.map(copy);
	if (!value || typeof value !== "object" || value instanceof Date)
		return value;
	const clone = Object.create(Object.getPrototypeOf(value));
	for (const [key, inner] of Object.entries(value)) clone[key] = copy(inner);
	return clone;
};

// Units of work run one after another here (a real database lets them overlap and keeps them apart; that is
// what the integration tests check), and one started inside another joins it.
const inside = new AsyncLocalStorage<true>();
let queue: Promise<unknown> = Promise.resolve();

vi.mock("@/server/lib/transaction", () => ({
	currentSession: () => undefined,
	inSession: (options?: object) => ({ ...options }),
	TransactionsUnavailable: class extends Error {},
	inTransaction: (work: () => Promise<unknown>) => {
		if (inside.getStore()) return work();
		const run = async () => {
			const registered = slot.__unitOfWorkEmulation;
			const before = registered
				? Object.fromEntries(
						registered.keys.map(key => [key, copy(registered.state[key])])
					)
				: {};
			try {
				return await inside.run(true, work);
			} catch (error) {
				if (registered) Object.assign(registered.state, before);
				throw error;
			}
		};
		const result = queue.then(run, run);
		queue = result.catch(() => undefined);
		return result;
	},
}));
