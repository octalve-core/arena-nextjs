/**
 * Which database holds the core records (ADR 0015, stage 3).
 *
 * The 14 models that take part in a unit of work (wallet, wallet history, transaction, pending history, user,
 * notification, airtime converter, conversion number, become-agent, referral, bonus, education pin, content,
 * webhook) move to PostgreSQL together, because one PostgreSQL transaction cannot include a MongoDB write
 * (docs/postgres-migration.md, "Stage 3 plan"). `DATA_STORE_CORE` says where they live:
 *
 *   mongo     (default) every repository reads and writes MongoDB, as before
 *   postgres  the core repositories read and write PostgreSQL, and `inTransaction` is a PostgreSQL transaction
 *
 * It is read at the moment of use, not at start-up, so a test can run the same file against both. Anything else is
 * an error, not a guess: a misspelt value silently running on the wrong database is how money goes missing.
 *
 * This switch is temporary. The flip (step 3.4) makes `postgres` the only choice and deletes the MongoDB
 * implementations, and stage 6 deletes this file.
 */
export type DataStore = "mongo" | "postgres";

export class UnknownDataStore extends Error {
	constructor(value: string) {
		super(
			`DATA_STORE_CORE must be "mongo" or "postgres" (it is "${value.slice(0, 40)}")`
		);
		this.name = "UnknownDataStore";
	}
}

/** The database the core records are on right now. */
export const coreStore = (): DataStore => {
	const value = process.env.DATA_STORE_CORE?.trim();
	if (!value || value === "mongo") return "mongo";
	if (value === "postgres") return "postgres";
	throw new UnknownDataStore(value);
};

/**
 * One repository with two implementations, the one for the current store answering each call. `get` resolves at
 * call time, so the exported object keeps working when the store changes between calls (tests do that), and a
 * method that calls its own repository by name (`walletRepository.take` inside `debit`) reaches the right side.
 *
 * Both implementations must have the same methods: the type says so, and the repository's contract test runs the
 * same cases against each.
 */
export const byStore = <T extends object>(implementations: {
	mongo: T;
	postgres: T;
}): T => {
	const current = () => implementations[coreStore()];
	return new Proxy({} as T, {
		get: (_target, property) => Reflect.get(current(), property),
		has: (_target, property) => Reflect.has(current(), property),
		ownKeys: () => Reflect.ownKeys(current()),
		getOwnPropertyDescriptor: (_target, property) => {
			const descriptor = Reflect.getOwnPropertyDescriptor(current(), property);
			return descriptor && { ...descriptor, configurable: true };
		},
		// A test replaces a method to make it fail (`vi.spyOn(repository, "create")`): the replacement goes to the
		// implementation in use, so it is seen by every caller, and undoing it restores the original.
		defineProperty: (_target, property, descriptor) =>
			Reflect.defineProperty(current(), property, descriptor),
		deleteProperty: (_target, property) =>
			Reflect.deleteProperty(current(), property),
	});
};
