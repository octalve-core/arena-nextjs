import type { SerialScope } from "../lib/serial";
import { postgresAirtimeConverterRepository } from "./postgres/airtime-converter";

/** What the airtime-converter repository does, whichever database answers. */
export interface AirtimeConverterRepository {
	findById(id: unknown): PromiseLike<any>;
	build(data: object): any;
	save(doc: any): PromiseLike<unknown>;
	remove(id: unknown): PromiseLike<any>;
	nextSerial(category: string, scope?: SerialScope): PromiseLike<string>;
	pageOf(
		criteria: { user?: unknown },
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	/** null when it was already completed or declined */
	decline(id: unknown, reason: unknown): PromiseLike<any>;
	findDetailed(id: unknown): PromiseLike<any>;
	/** the request as it was, or null when it was already completed or declined */
	complete(id: unknown): PromiseLike<any>;
	reopen(id: unknown, statusText: string): PromiseLike<any>;
}

export const airtimeConverterRepository: AirtimeConverterRepository =
	postgresAirtimeConverterRepository;
