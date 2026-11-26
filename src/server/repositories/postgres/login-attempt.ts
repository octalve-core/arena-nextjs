import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { recordOf } from "./values";
import type { LoginAttemptRepository } from "../login-attempt.repository";

const record = (row: any) => recordOf(row, { userId: "user" });

/** `findByIdAndUpdate(..., { new: true })`: the row after the change, null when there is none. */
const change = async (
	where: { id?: string; userId?: string },
	data: object
) => {
	try {
		const key = where.id ? { id: where.id } : { userId: where.userId! };
		return record(await exec().login.update({ where: key, data }));
	} catch (error: any) {
		if (error?.code === "P2025") return null;
		throw error;
	}
};

/** Failed-login counting and the temporary suspension that follows too many attempts. */
export const postgresLoginAttemptRepository: LoginAttemptRepository = {
	findByUser: async userId => {
		const user = idOf(userId);
		return user
			? record(await exec().login.findUnique({ where: { userId: user } }))
			: null;
	},
	create: async userId => {
		const user = idOf(userId);
		if (!user) throw new TypeError('"user" must be an id');
		return record(
			await exec().login.create({
				data: { id: newId(), userId: user, userPath: "User", attempt: 1 },
			})
		)!;
	},
	/** One more failed attempt: a single increment, so two wrong passwords at the same moment both count. */
	bumpAttempt: async id => {
		const key = idOf(id);
		return key ? change({ id: key }, { attempt: { increment: 1 } }) : null;
	},
	suspend: async (id, until) => {
		const key = idOf(id);
		return key
			? change(
					{ id: key },
					{ status: false, statusText: "suspended", duration: until }
				)
			: null;
	},
	removeForUser: async userId => {
		const user = idOf(userId);
		if (user) await exec().login.deleteMany({ where: { userId: user } });
	},
	clearAttempts: async userId => {
		const user = idOf(userId);
		return user ? change({ userId: user }, { attempt: 0 }) : null;
	},
	reactivate: async (id, noOfSuspension) => {
		const key = idOf(id);
		return key
			? change(
					{ id: key },
					{
						attempt: 0,
						status: true,
						statusText: "active",
						duration: null,
						no_of_suspension: Number(noOfSuspension) + 1,
					}
				)
			: null;
	},
};
