import { postgresJwtTokenRepository } from "./postgres/jwt-token";

/** The one token a person's current session on a channel holds (a newer login replaces it). */
export interface JwtTokenRepository {
	findForChannel(userId: unknown, channel: string): PromiseLike<any>;
	/** Makes `token` the one token the person's session on this channel holds (a newer login replaces the old one). */
	saveForChannel(
		userId: unknown,
		channel: string,
		token: string
	): PromiseLike<any>;
}

export const jwtTokenRepository: JwtTokenRepository =
	postgresJwtTokenRepository;
