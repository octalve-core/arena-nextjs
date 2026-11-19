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
	/** What the person is shown of their keys: both keys and the address. */
	showFor: (user: unknown) =>
		ApikeyModel.findOne({ user }).select("live_key test_key webhook"),
	/** Does somebody already have this key? `kind` is the key's field. */
	isTaken: async (kind: "test_key" | "live_key", key: string) =>
		!!(await ApikeyModel.findOne({ [kind]: key })),
	create: async (data: {
		user: unknown;
		test_key: string;
		live_key: string;
	}) => {
		const doc = new ApikeyModel(data);
		await doc.save();
		return doc;
	},
	setKeys: (id: unknown, keys: { test_key: string; live_key: string }) =>
		ApikeyModel.findByIdAndUpdate(id, keys),
	setWebhook: (id: unknown, webhook: string) =>
		ApikeyModel.findByIdAndUpdate(id, { webhook }, { new: true }),
	/** (ISS-0048: the record has no such field, so nothing is stored.) */
	setPrivilege: (id: unknown, privilege: string) =>
		ApikeyModel.findByIdAndUpdate(id, { privilege }, { new: true }),
};
