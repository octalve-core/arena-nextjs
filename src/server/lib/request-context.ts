import type { ApiRequest } from "../http/types";
import { domainOf } from "../repositories/wallet.repository";
import type { PurchaseContext } from "../services/purchase.service";

/** What a service needs to know about the caller, taken from the request once, by the controller. */
export const purchaseContextOf = (req: ApiRequest): PurchaseContext => ({
	user: req?.user,
	channel: req?.userAuth,
	domain: domainOf(req?.userDomain),
	deviceInfo: req?.deviceInfo,
	authorization: req?.header?.("Authorization"),
});
