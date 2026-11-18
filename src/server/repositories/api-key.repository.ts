import ApikeyModel from "../models/apikey.model";
import { inSession } from "../lib/transaction";

/** A reseller's API keys (one live and one test key per person). */
export const apiKeyRepository = {
	/** The key record a presented key belongs to; `level` is the part of the key after the first `_` ("live" or other = test). */
	findByKey: (level: string | undefined, key: string) =>
		ApikeyModel.findOne(
			level === "live" ? { live_key: key } : { test_key: key },
			null,
			inSession()
		),
	/** The person's key record (with the address the reseller wants to be told at). */
	findForUser: (user: unknown) => ApikeyModel.findOne({ user }),
};
