import { postgresPendingHistoryRepository } from "./postgres/pending-history";

/**
 * True when the database refused a record because another one already holds the same funding key: PostgreSQL's unique
 * violation (Prisma P2002) on the `funding_key` constraint.
 */
export const isDuplicateFundingKey = (error: any): boolean =>
	error?.code === "P2002" &&
	String(
		error?.meta?.driverAdapterError?.cause?.constraint?.index ?? ""
	).includes("funding_key");

/** What the pending-history repository does, whichever database answers (tests/contracts/pending-history-repository.contract.ts). */
export interface PendingHistoryRepository {
	create(data: object): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
	findByNestedReference(reference: unknown): PromiseLike<any>;
	findByEitherReference(reference: string): PromiseLike<any>;
	findByTransferCode(transferCode: string): PromiseLike<any>;
	findByMonnifyReference(transactionReference: unknown): PromiseLike<any>;
	findByFlutterwaveRef(flwRef: unknown): PromiseLike<any>;
	findByFundingKey(fundingKey: string): PromiseLike<any>;
	update(id: unknown, data: object): PromiseLike<any>;
	updateOpenCardPayment(
		reference: unknown,
		userId: unknown,
		data: object
	): PromiseLike<any>;
	decide(id: unknown, action: "approved" | "declined"): PromiseLike<any>;
	settleUnlessSuccess(id: unknown, data: object): PromiseLike<any>;
	setAction(id: unknown, action: string): PromiseLike<any>;
	findDetailed(id: unknown): PromiseLike<any>;
	fundingByProvider(): PromiseLike<
		Record<string, { monthly: any[]; daily: any[]; weekly: any[] }>
	>;
	pageAwaitingApproval(
		options: { domain: string; type: string; search?: any },
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	pageOfProviderFundings(
		options: { provider: string; search?: any },
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
}

export const pendingHistoryRepository: PendingHistoryRepository =
	postgresPendingHistoryRepository;
