import bcrypt from "bcryptjs";
import { FailureLimiter } from "./secret-gate";
import { ServiceError } from "./service-error";

/** Wrong transaction PINs per person: four digits must not be guessable at the call rate. */
export const wrongPins = new FailureLimiter("wallet-pin", 5, 15 * 60_000);

/** Throws unless `pin` is the person's transaction PIN. After five wrong ones even the right one is refused. */
export async function checkWalletPin(
	userId: unknown,
	hash: string,
	pin: unknown,
	wrong = { msg: "Invalid wallet pin", param: "wallet_pin" }
): Promise<void> {
	const key = String(userId);
	// counted before it is compared, so guesses sent together cannot all be tried
	if (!(await wrongPins.take(key)))
		throw new ServiceError(
			400,
			"Too many wrong PIN attempts, please try again in 15 minutes",
			wrong.param
		);
	if (!(await bcrypt.compare(String(pin), hash)))
		throw new ServiceError(400, wrong.msg, wrong.param);
	await wrongPins.succeed(key);
}
