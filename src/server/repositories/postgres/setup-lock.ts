import { exec } from "./exec";
import type { SetupLockRepository } from "../setup-lock.repository";

export const postgresSetupLockRepository: SetupLockRepository = {
	/** Takes the lock: the INSERT that creates the row wins, a second one finds it there (primary key) and gets false. */
	claim: async id =>
		(
			await exec().setupLock.createMany({
				data: [{ id }],
				skipDuplicates: true,
			})
		).count === 1,
	release: async id => {
		await exec().setupLock.deleteMany({ where: { id } });
	},
};
