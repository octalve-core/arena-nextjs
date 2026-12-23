import { newId } from "../../lib/new-id";
import { getPrisma, Prisma } from "../../lib/prisma";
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
	takeAttempt: async userId => {
		const user = idOf(userId);
		if (!user) throw new TypeError('"user" must be an id');
		// One statement, on the client itself: each caller gets a number of its own, and an attempt that was counted
		// stays counted whatever becomes of the request.
		const rows = await getPrisma().$queryRaw<
			{ id: string; attempt: number }[]
		>(Prisma.sql`
			INSERT INTO logins (id, user_id, user_path, attempt, updated_at)
			VALUES (${newId()}, ${user}, 'User', 1, now())
			ON CONFLICT (user_id) DO UPDATE SET attempt = logins.attempt + 1, updated_at = now()
			RETURNING id, attempt`);
		return { _id: rows[0].id, attempt: Number(rows[0].attempt) };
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
	// Only a suspended row is reactivated: of several requests that saw it expire, one does it, and none of them
	// wipes the attempts the others have counted since.
	reactivate: async (id, noOfSuspension) => {
		const key = idOf(id);
		if (!key) return null;
		await exec().login.updateMany({
			where: { id: key, status: false },
			data: {
				attempt: 0,
				status: true,
				statusText: "active",
				duration: null,
				no_of_suspension: Number(noOfSuspension) + 1,
			},
		});
		return record(await exec().login.findUnique({ where: { id: key } }));
	},
};
