import type { ApiRequest } from "../http/types";
import {
	isDisabledStaff,
	isEmployee,
	mayCall,
	type StaffLike,
} from "../../shared/staff";

/** The route a request matched, as it is registered: `PUT /user/manage-users/:user`. */
export const routeKeyOf = (req: ApiRequest): string | null =>
	req.routePath
		? `${req.method} ${String(req.baseUrl ?? "").replace(/^\/api\/v\d+/, "")}${req.routePath}`
		: null;

/**
 * Why somebody who works for the site may not make this request, or null when they may (ADR 0017). Asked once, inside
 * the sign-in check, so no route can forget it. It fails closed: a route nobody listed for the role is refused, and
 * so is a request whose route is not known.
 */
export const staffRefusal = (
	req: ApiRequest,
	user: StaffLike,
	channel: string
): string | null => {
	if (isDisabledStaff(user))
		return "Your account has been disabled, please contact the administrator";
	if (!isEmployee(user)) return null;
	// an employee works in the app: a key would outlive the sign-in rules, and nothing they do needs one
	if (channel === "api") return "Your role does not include API access";
	const route = routeKeyOf(req);
	return route && mayCall(user, route)
		? null
		: "Your role does not include this action";
};
