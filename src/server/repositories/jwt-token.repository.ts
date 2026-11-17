import JwtToken from "../models/jwt-token.model";
import { inSession } from "../lib/transaction";

/** The one token a person's current session on a channel holds (a newer login replaces it). */
export const jwtTokenRepository = {
	findForChannel: (userId: unknown, channel: string) =>
		JwtToken.findOne({ user: userId, channel }, null, inSession()),
};
