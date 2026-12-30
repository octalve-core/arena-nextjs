import type { SerialScope } from "../lib/serial";
import { postgresTransactionRepository } from "./postgres/transaction";

/** What a transactions list may be narrowed by. The `*Like` words match anywhere, ignoring case. */
export interface TransactionCriteria {
	domain?: string;
	user?: unknown;
	type?: string;
	/** Completed sales only: `status` true and code 200 (a `code` below replaces the 200). */
	delivered?: boolean;
	/** The first moment, and optionally the end, of the time the transaction was made in. */
	since?: string;
	before?: string;
	categoryLike?: string;
	/** Replaces `type`. */
	typeLike?: string;
	networkLike?: string;
	code?: number;
	/** Matches the item id, the description or the reference. */
	search?: string;
}

/** One kind of product in a report: how many were sold, for how much, and what was earned on them. */
export interface TypeTotals {
	type: string;
	count: number;
	amount: number;
	profit: number;
}

/** What the agent's statistics add up: completed live sales, narrowed by kind, category and network. */
export interface SalesFilter {
	type?: string;
	typeLike?: string;
	categoryLike?: string;
	networkLike?: string;
}

/**
 * The state a claim is made in: the provider's answer is still this code (`resCode`: what the provider last said, as
 * `properties.resData.code`), or the transaction's own `code` is this one, or is anything but this one. The same
 * three guards on both databases; a repository turns one into its own condition.
 */
export type ClaimGuard =
	{ resCode: number } | { code: number } | { codeIsNot: number };

/** What the transaction repository does, whichever database answers (tests/contracts/transaction-repository.contract.ts). */
export interface TransactionRepository {
	create(data: object): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	findByReference(reference: unknown): PromiseLike<any>;
	findForDisplay(id: unknown, hideProfit: boolean): PromiseLike<any>;
	update(id: unknown, data: object): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
	totalSuccessfulAmount(userId: unknown): PromiseLike<number>;
	historyOfUser(userId: unknown): PromiseLike<any[]>;
	salesSummary(
		user: { _id?: unknown; privilege?: string; isAdmin?: boolean },
		domain: string
	): PromiseLike<{
		dash1: any[];
		dash2: any[];
		dash3: any[];
		dash4: any[];
		dayCount: number;
	}>;
	pageOf(
		criteria: TransactionCriteria,
		requestQuery: Record<string, unknown> | undefined,
		showProfit: boolean
	): PromiseLike<{ data: any[]; total: number }>;
	/** what `pageOf` would list for these criteria, added up by kind of product, the largest amount first */
	totalsByType(criteria: TransactionCriteria): PromiseLike<TypeTotals[]>;
	periodTotals(
		filter: SalesFilter,
		field?: "amount" | "profit"
	): PromiseLike<{ monthly: any[]; daily: any[]; weekly: any[] }>;
	findApiTransaction(id: unknown): PromiseLike<any>;
	nextSerial(category: string, scope?: SerialScope): PromiseLike<string>;
	changeIf(id: unknown, guard: ClaimGuard, data: object): PromiseLike<any>;
}

export const transactionRepository: TransactionRepository =
	postgresTransactionRepository;
