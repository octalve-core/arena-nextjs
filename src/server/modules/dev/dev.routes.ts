import type { ApiRequest, ApiResponse } from "../../http/types";
import { Router } from "../../http/router";
import { FailureLimiter, sameSecret } from "../../lib/secret-gate";
import { appEnv, devToolsAccess } from "../../../shared/dev-tools";
import {
	clearDevEmails,
	getDevEmails,
	listMailboxes,
} from "../../lib/dev-inbox";

// GET / DELETE /api/v1/dev/email-inbox: what the in-app dev inbox widget reads.
// Where the dev tools are off (always, in production) this answers a plain 404, as if it did not exist. On a
// staging deployment (reachable by other people, holding PINs and reset codes) it also needs the shared
// DEV_TOOLS_TOKEN, compared in constant time and rate-limited per IP. On your own machine it is open. (ADR 0011)
const router = new Router();

const TOKEN_HEADER = "x-dev-tools-token";
const TOKEN_FAILURE_LIMIT = 5; // wrong tokens per IP per 5 minutes
const TOKEN_WINDOW_MS = 5 * 60_000;

const failures = new FailureLimiter(
	"dev-tools-token",
	TOKEN_FAILURE_LIMIT,
	TOKEN_WINDOW_MS
);

const refuse = (res: ApiResponse, status: number, msg: string) =>
	res.status(status).json({ error: [{ msg, param: "server" }] });

/** A browser's own origin only. Parsed, never a substring test ("evil-localhost.com" must not pass). */
function crossOrigin(req: ApiRequest): boolean {
	const origin = req.headers["origin"];
	if (!origin) return false; // not a browser cross-site request (curl, server-to-server, same-origin GET)
	const host = req.headers["x-forwarded-host"] || req.headers["host"];
	try {
		return new URL(origin).host !== host;
	} catch {
		return true;
	}
}

/** true = the caller may proceed (otherwise a response has been sent). */
async function gate(req: ApiRequest, res: ApiResponse): Promise<boolean> {
	const access = devToolsAccess();
	if (access.kind === "off") {
		refuse(res, 404, "Not found");
		return false;
	}
	if (access.kind === "open") return true;

	const given = req.headers[TOKEN_HEADER] ?? "";
	if (!given) {
		refuse(res, 401, "The dev tools token is required.");
		return false;
	}
	if (await failures.blocked(req.ip)) {
		refuse(
			res,
			429,
			"Too many wrong tokens. Please try again in a few minutes."
		);
		return false;
	}
	if (!sameSecret(given, access.token)) {
		await failures.fail(req.ip);
		refuse(res, 401, "The dev tools token is wrong.");
		return false;
	}
	await failures.succeed(req.ip); // a correct token is refunded: the widget polls
	return true;
}

router
	.route("/email-inbox")
	.get(async (req: ApiRequest, res: ApiResponse) => {
		if (!(await gate(req, res))) return;
		// `?to=<address>` narrows to one mailbox; `mailboxes` always lists every address (with counts) so a
		// client can offer the filter.
		const to = typeof req.query.to === "string" ? req.query.to : undefined;
		res.json({
			data: {
				emails: getDevEmails(to),
				mailboxes: listMailboxes(),
				mode: appEnv(),
			},
		});
	})
	.delete(async (req: ApiRequest, res: ApiResponse) => {
		if (devToolsAccess().kind !== "off" && crossOrigin(req))
			return refuse(res, 403, "Cross-origin request blocked");
		if (!(await gate(req, res))) return;
		clearDevEmails();
		res.json({ data: { cleared: true } });
	});

export default router;
