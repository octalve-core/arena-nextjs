import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { recordOf } from "./values";
import type { JwtTokenRepository } from "../jwt-token.repository";

const record = (row: any) => recordOf(row, { userId: "user" });

export const postgresJwtTokenRepository: JwtTokenRepository = {
	isCurrent: async (userId, token) => {
		const user = idOf(userId);
		if (!user) return false;
		const held = await exec().jwtToken.findMany({
			where: { userId: user },
			select: { token: true },
		});
		// someone who has never signed in holds nothing that could have been replaced
		return !held.length || held.some(row => row.token === token);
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
