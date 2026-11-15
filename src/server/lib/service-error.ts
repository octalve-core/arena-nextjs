import type { ApiResponse } from "../http/types";
import { ErrorResponse } from "./api-helpers";

/**
 * A business-rule refusal raised by a service (ADR 0006). Services know nothing about `req`/`res`; the
 * controller turns this into the API's usual error body, exactly as the legacy handlers wrote it.
 */
export class ServiceError extends Error {
	constructor(
		readonly status: number,
		message: string,
		readonly param?: string,
		/** a ready-made `error: [...]` list (several fields, or suggestions) */
		readonly list?: unknown[],
		/** a complete body to send instead of `{ error: [...] }` (provider failures carry code/reference) */
		readonly body?: Record<string, unknown>
	) {
		super(message);
		this.name = "ServiceError";
	}
}

/** Sends a ServiceError the way the legacy `ErrorResponse(res, status, msg, param, list, body)` did. */
export const respondServiceError = (res: ApiResponse, e: ServiceError) =>
	ErrorResponse(res, e.status, e.message, e.param, e.list as any[], e.body);
