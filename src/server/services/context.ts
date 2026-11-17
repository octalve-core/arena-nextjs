import type { Domain } from "../repositories/wallet.repository";

/** Who is acting and how, as the services need it (taken from the request once, by the controller). */
export interface ActorContext {
	user: {
		_id: unknown;
		email?: string;
		privilege?: string;
		firstName?: string;
		lastName?: string;
	};
	/** how the caller authenticated: "api" callers (resellers) are exempt from the wallet PIN */
	channel?: string;
	domain: Domain;
	deviceInfo?: unknown;
}
