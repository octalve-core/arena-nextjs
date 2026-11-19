import { APIfeatures } from "../lib/api-helpers";

/**
 * Applies the request's `page`, `limit` and `sort` to a query, with `defaultSort` when the request gives none.
 * Listing repositories use it so the callers never build a database query themselves.
 */
export const paged = (
	query: any,
	requestQuery: Record<string, unknown> | undefined,
	defaultSort: string
) =>
	new APIfeatures(query, requestQuery ?? {}, defaultSort).paginating().sorting()
		.query;
