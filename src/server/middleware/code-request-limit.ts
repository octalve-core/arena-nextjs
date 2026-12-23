import type { ApiRequest, ApiResponse, NextFn } from "../http/types";
import { ErrorResponse } from "../lib/api-helpers";
import { codeRequestsFrom, codesMailedTo } from "../lib/code-limits";

/**
 * Stands in front of the open endpoints that e-mail a one-time code to whoever is named in the request (the
 * password reset and the resend of the activation code). It refuses an e-mail that is not text, and counts the
 * request per address of the requester and per e-mail address it would be sent to, so nobody can be mailed a
 * flood and nobody can cheaply ask for many people's codes (ISS-0058).
 *
 * It runs BEFORE anything looks the person up, and counts a request whether or not the person exists: the limit
 * must not tell a visitor who has an account. Because it also runs before `UserLoginTimer`, which answers 404 for
 * an unknown e-mail on the reset route, those requests are counted too.
 */
export const limitCodeRequests = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	const email = req?.body?.email;
	if (typeof email !== "string" || !email.trim())
		return ErrorResponse(res, 400, "Email required", "email");

	const mailbox = email.trim().toLowerCase();
	if (
		(await codeRequestsFrom.blocked(req.ip)) ||
		(await codesMailedTo.blocked(mailbox))
	)
		return ErrorResponse(
			res,
			429,
			"Too many requests for a code. Please try again in a few minutes.",
			"email"
		);
	await codeRequestsFrom.fail(req.ip);
	await codesMailedTo.fail(mailbox);
	next();
};
