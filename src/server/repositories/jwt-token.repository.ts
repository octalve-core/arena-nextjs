import { postgresJwtTokenRepository } from "./postgres/jwt-token";

/** The one token a person's current session on a channel holds (a newer login replaces it). */
export interface JwtTokenRepository {
	/**
	 * Whether `token` is one of the sessions the person holds now (on any channel). Which channel a request says it
	 * is on is the caller's word, so it does not decide this. True for a person who holds no session at all.
	 */
	isCurrent(userId: unknown, token: string): PromiseLike<boolean>;
	/** Makes `token` the one token the person's session on this channel holds (a newer login replaces the old one). */
	saveForChannel(
		userId: unknown,
		channel: string,
		token: string
	): PromiseLike<any>;
}

export const jwtTokenRepository: JwtTokenRepository =
	postgresJwtTokenRepository;
