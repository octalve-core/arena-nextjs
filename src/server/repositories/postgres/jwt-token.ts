import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { recordOf } from "./values";
import type { JwtTokenRepository } from "../jwt-token.repository";

const record = (row: any) => recordOf(row, { userId: "user" });

export const postgresJwtTokenRepository: JwtTokenRepository = {
	findForChannel: async (userId, channel) => {
		const user = idOf(userId);
		return user && typeof channel === "string"
			? record(
					await exec().jwtToken.findUnique({
						where: { userId_channel: { userId: user, channel } },
					})
				)
			: null;
	},
	/** One row for the person's session on a channel: a newer login replaces the token in one upsert. */
	saveForChannel: async (userId, channel, token) => {
		const user = idOf(userId);
		if (!user) throw new TypeError('"user" must be an id');
		return record(
			await exec().jwtToken.upsert({
				where: { userId_channel: { userId: user, channel } },
				create: { id: newId(), userId: user, channel, token },
				update: { token },
			})
		)!;
	},
};
