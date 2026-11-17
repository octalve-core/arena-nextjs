import JwtToken from "../models/jwt-token.model";
import { inSession } from "../lib/transaction";

/** The one token a person's current session on a channel holds (a newer login replaces it). */
export const jwtTokenRepository = {
	findForChannel: (userId: unknown, channel: string) =>
		JwtToken.findOne({ user: userId, channel }, null, inSession()),
	/** Makes `token` the one token the person's session on this channel holds (a newer login replaces the old one). */
	saveForChannel: (userId: unknown, channel: string, token: string) =>
		JwtToken.findOneAndUpdate(
			{ user: String(userId), channel },
			{ token },
			inSession({ new: true, upsert: true, setDefaultsOnInsert: true })
		),
};
