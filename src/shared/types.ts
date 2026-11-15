/** One entry of the API's error list. */
export interface ApiErrorItem {
	msg: string;
	param?: string;
	detail?: string;
}

/** Every failed API call responds with this body. */
export interface ApiErrorBody {
	error: ApiErrorItem[];
}

/** Pagination envelope produced by the API's `pagination()` helper. */
export interface Paginated<T = unknown> {
	nextPage: number | null;
	prevPage: number | null;
	limit: number;
	page: number;
	next: boolean;
	prev: boolean;
	total: number;
	result: T;
}
