import type { SerialScope } from "../lib/serial";
import { postgresWalletHistoryRepository } from "./postgres/wallet-history";

/** What the wallet-history repository does, whichever database answers (tests/contracts/wallet-history-repository.contract.ts). */
export interface WalletHistoryRepository {
	create(data: object): PromiseLike<any>;
	findByIds(ids: unknown): PromiseLike<any[]>;
	findReferralPayments(user: unknown, referee: unknown): PromiseLike<any[]>;
	findByData(
		key: "transactionReference" | "flw_ref" | "reference",
		value: unknown
	): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	findByFlutterwaveRef(flwRef: unknown): PromiseLike<any>;
	findForTransaction(transactionId: unknown): PromiseLike<any>;
	removeForTransaction(transactionId: unknown): PromiseLike<any>;
	update(id: unknown, data: object): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
	topUpsOfUser(userId: unknown): PromiseLike<any[]>;
	totalsOfUser(
		userId: unknown,
		domain: string
	): PromiseLike<{
		purchase: number;
		commission: number;
		wallet: number;
		bonus: number;
	}>;
	pageOfHistory(
		options: { domain: string; userId?: unknown; title?: string; search?: any },
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	pageOfManual(
		domain: string,
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	nextSerial(category: string, scope?: SerialScope): PromiseLike<string>;
}

export const walletHistoryRepository: WalletHistoryRepository =
	postgresWalletHistoryRepository;
