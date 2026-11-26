/**
 * A repository that finds nothing: every method answers null (a list method, `[]`), unless the test gives it one
 * (`emptyRepository({ create: async d => ({ _id: "x", ...d }) })`). For a test whose subject is not the records.
 * It stands in for a repository's interface (ADR 0015: the services depend on it, never on a model).
 */
export const emptyRepository = <T extends object = Record<string, any>>(
	methods: Partial<Record<string, (...args: any[]) => unknown>> = {}
): T =>
	new Proxy(methods, {
		get: (target, property) => {
			if (typeof property === "symbol" || property === "then") return undefined;
			if (property in target) return target[property];
			return async () =>
				/^(all|list|page|find\w*s$)/.test(property) ? [] : null;
		},
	}) as unknown as T;
