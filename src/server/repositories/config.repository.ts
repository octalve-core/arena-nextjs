import { postgresConfigRepository } from "./postgres/config";

/** The agent's feature switches and limits (use case), and commission settings. Both are single rows. */
export interface ConfigRepository {
	useCase(): PromiseLike<any>;
	/** The use case, made with its defaults when none exists yet. */
	useCaseOrCreate(): PromiseLike<any>;
	/**
	 * The use-case rows as a list (there is one). Some callers still take the list (`referralSystem`
	 * reads `usecase?.[0]`), so the funding code passes it on as it got it.
	 */
	useCases(): PromiseLike<any[]>;
	settings(): PromiseLike<any>;
	/** The commission settings as a list (there is one, or none yet). */
	settingsList(): PromiseLike<any[]>;
	createSettings(data: object): PromiseLike<any>;
	updateSettings(id: unknown, patch: object): PromiseLike<any>;
	findSettings(id: unknown): PromiseLike<any>;
	createUseCase(data: object): PromiseLike<any>;
	updateUseCase(id: unknown, patch: object): PromiseLike<any>;
	findUseCase(id: unknown): PromiseLike<any>;
}

export const configRepository: ConfigRepository = postgresConfigRepository;
