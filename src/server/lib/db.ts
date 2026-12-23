import { getPrisma } from "./prisma";

/**
 * Is the database answering right now? One trivial query, remembered for a few seconds so that a monitor that asks
 * often does not keep a serverless database awake (and the probe never waits long for one that is down).
 */
const REMEMBER_MS = 10_000;
const TIMEOUT_MS = 2_000;
let last: { at: number; up: boolean } | undefined;

export const databaseConnected = async (): Promise<boolean> => {
	if (last && Date.now() - last.at < REMEMBER_MS) return last.up;
	let up = false;
	try {
		await Promise.race([
			getPrisma().$queryRaw`SELECT 1`,
			new Promise((_, reject) =>
				setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS).unref?.()
			),
		]);
		up = true;
	} catch {
		up = false;
	}
	last = { at: Date.now(), up };
	return up;
};
