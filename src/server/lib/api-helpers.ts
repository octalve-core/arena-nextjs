import { randomInt } from "node:crypto";
import type { ApiResponse } from "../http/types";
import type { ApiErrorBody, Paginated } from "@/shared/types";

export { numberWithCommas } from "@/shared/format";

export class APIfeatures {
	query: any;
	queryString: any;
	querySort: any;

	constructor(query?: any, queryString?: any, querySort?: any) {
		this.query = query;
		this.queryString = queryString;
		this.querySort = querySort;
	}

	sorting() {
		if (this.queryString.sort) {
			let sort = this.queryString.sort;

			let sortBy = Array.isArray(sort)
				? sort?.join(" ")
				: sort?.split(",").join(" ");

			this.query = this.query.sort(sortBy);
		} else {
			this.query = this.querySort
				? this.query.sort(this.querySort)
				: this.query.sort("name");
		}

		return this;
	}

	paginating() {
		let page = this.queryString.page * 1 || 1,
			limit = this.queryString.limit * 1 || 10,
			skip = (page - 1) * limit;
		this.query = this.query.skip(skip).limit(limit);

		return this;
	}
}

export const ErrorResponse = (
	res: ApiResponse,
	status?: number,
	msg?: string,
	param?: string | string[],
	array?: any[],
	object?: ApiErrorBody | Record<string, unknown>
) => {
	res.status(status ? status : 400).json(
		object
			? object
			: {
					error: array ? [...array] : [{ msg, param }],
				}
	);
};

/**
 * A number of things to buy: a whole number from 1 up, written in digits only. It is charged as a number and passed
 * to the provider as written, so anything the two could read differently ("0.5", "1e3", "0x10") is refused.
 */
export const isWholeCount = (value: unknown): boolean =>
	/^[1-9]\d{0,6}$/.test(String(value ?? ""));

export const getUniquePasscode = (
	length?: number | string,
	alpha?: boolean | string
) => {
	var p = "1234567890";
	if (alpha)
		p = "1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
	// crypto, not Math.random: these become activation PINs and generated passwords.
	return [...Array(length ? Number(length) : 4)].reduce(
		a => a + p[randomInt(p.length)],
		""
	);
};

export const pagination = (
	total: number,
	pageNum: any,
	limitNum: any,
	result: any
): Paginated => {
	let page = pageNum * 1 || 1,
		limit = limitNum * 1 || 10,
		skip = (page - 1) * limit;
	const end = page * limit;

	return {
		nextPage: end < total ? page + 1 : null,
		prevPage: skip > 0 ? page - 1 : null,
		limit,
		page,
		next: end < total ? true : false,
		prev: skip > 0 ? true : false,
		total,
		result,
	};
};
