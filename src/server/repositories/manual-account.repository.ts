import { postgresManualAccountRepository } from "./postgres/manual-account";

/** Bank accounts the agent shows customers to pay into by hand. */
export interface ManualAccountRepository {
	findByAccount(bank_code: string, account_number: string): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	list(): PromiseLike<any[]>;
	/** Saves an account and returns the saved record. */
	create(data: object): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
}

export const manualAccountRepository: ManualAccountRepository =
	postgresManualAccountRepository;
