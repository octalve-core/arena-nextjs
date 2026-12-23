import { serialAfter } from "@/server/lib/serial";

/**
 * In-memory stand-ins for the repositories, for unit tests of the services (ADR 0015: the services depend on a
 * repository's interface, never on a model, so a test replaces the repository). Each fake works on the test's own
 * state (a getter, so a test may replace its arrays between cases) and keeps the promises the real one keeps:
 * a guarded `take` refuses to overdraw, `add` moves a pocket by any amount, `sweepToAvailable` moves a pocket whole.
 * That the real repositories keep them against a real database is what tests/contracts and tests/postgres check.
 */

type Domain = "live" | "test";
const field = (domain: Domain, pocket: string) =>
	domain === "test" ? `test_${pocket}` : pocket;

/** A wallet repository over the wallet `find` gives for a person (a copy is returned, as a database would). */
export function fakeWalletRepository(
	find: (userId: unknown) => any | undefined | null,
	extra: Record<string, (...args: any[]) => unknown> = {}
) {
	const add = async (
		userId: unknown,
		domain: Domain,
		pocket: string,
		amount: number
	) => {
		const wallet = find(userId);
		if (!wallet) return null;
		const key = field(domain, pocket);
		wallet[key] = Number(wallet[key] ?? 0) + Number(amount);
		return { ...wallet };
	};
	const take = async (
		userId: unknown,
		domain: Domain,
		pocket: string,
		amount: number
	) => {
		const wallet = find(userId);
		const key = field(domain, pocket);
		if (!wallet || !(Number(wallet[key] ?? 0) >= Number(amount))) return null;
		wallet[key] = Number(wallet[key] ?? 0) - Number(amount);
		return { ...wallet };
	};
	return {
		findByUser: async (userId: unknown) => {
			const wallet = find(userId);
			return wallet ? { ...wallet } : null;
		},
		add,
		take,
		credit: (userId: unknown, domain: Domain, amount: number) =>
			add(userId, domain, "available", amount),
		debit: (userId: unknown, domain: Domain, amount: number) =>
			take(userId, domain, "available", amount),
		addCommission: (userId: unknown, domain: Domain, amount: number) =>
			add(userId, domain, "commission", amount),
		sweepToAvailable: async (
			userId: unknown,
			domain: Domain,
			pocket: string
		) => {
			const wallet = find(userId);
			if (!wallet) return { wallet: null, moved: 0 };
			const from = field(domain, pocket);
			const to = field(domain, "available");
			const moved = Number(wallet[from] ?? 0);
			if (moved > 0) {
				wallet[from] = 0;
				wallet[to] = Number(wallet[to] ?? 0) + moved;
			}
			return { wallet: { ...wallet }, moved: moved > 0 ? moved : 0 };
		},
		...extra,
	};
}

/**
 * Records kept in a list: `create` gives each an `_id` and, unless `beforeSave` throws, keeps it; `remove` and
 * `update` find it by id. `nextSerial` answers the first serial of a category (a fresh day).
 */
export function fakeRecords(
	store: () => any[],
	options: {
		prefix: string;
		next: () => number;
		/** called before a record is kept: throw to make the save fail */
		beforeSave?: (data: any) => void;
		/** replaces the list after a removal (the test holds the list in a variable it may reassign) */
		replace?: (list: any[]) => void;
	}
) {
	const removeFrom = (id: unknown) => {
		const list = store();
		const kept = list.filter(item => String(item._id) !== String(id));
		if (options.replace) options.replace(kept);
		else list.splice(0, list.length, ...kept);
	};
	return {
		create: async (data: any) => {
			options.beforeSave?.(data);
			const record = { ...data, _id: `${options.prefix}${options.next()}` };
			store().push(record);
			return record;
		},
		findById: async (id: unknown) =>
			store().find(item => String(item._id) === String(id)) ?? null,
		remove: async (id: unknown) => {
			const found = store().find(item => String(item._id) === String(id));
			removeFrom(id);
			return found ?? null;
		},
		update: async (id: unknown, data: object) => {
			const found = store().find(item => String(item._id) === String(id));
			if (found) Object.assign(found, data);
			return found ?? null;
		},
		/** the guarded change (ClaimGuard): answers the record as it was, or nothing when the guard does not hold */
		changeIf: async (id: unknown, guard: any, data: object) => {
			const found = store().find(item => String(item._id) === String(id));
			if (!found) return null;
			const holds =
				"resCode" in guard
					? found.properties?.resData?.code === guard.resCode
					: "code" in guard
						? found.code === guard.code
						: found.code !== guard.codeIsNot;
			if (!holds) return null;
			const before = { ...found };
			Object.assign(found, data);
			return before;
		},
		findForTransaction: async (transaction: unknown) =>
			store().find(item => String(item.transaction) === String(transaction)) ??
			null,
		removeForTransaction: async (transaction: unknown) => {
			const found = store().filter(
				item => String(item.transaction) === String(transaction)
			);
			for (const item of found) removeFrom(item._id);
			return found[0] ?? null;
		},
		nextSerial: async (category: string) => serialAfter(category, []),
	};
}
