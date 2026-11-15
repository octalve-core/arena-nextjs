import { check } from "express-validator";
import type { ApiRequest, ApiResponse } from "../../http/types";
import { Router } from "../../http/router";
import { ErrorResponse } from "../../lib/api-helpers";
import { FailureLimiter, sameSecret } from "../../lib/secret-gate";
import { setupAccess } from "../../lib/setup";
import SetupLock from "../../models/setup-lock.model";
import UserModel from "../../models/user.model";
import { RegisterAgent } from "../user/user.controller";

// First-run setup (ADR 0012): the one UI path to create the site's first agent, replacing the developer-only
// `POST /user/register-agent` (which needs DEV_USERNAME/DEV_PASSWORD and is not reachable by the site owner).
//   GET  /api/v1/setup   is setup needed, and may it be done here?
//   POST /api/v1/setup   create the first agent (same result as register-agent: an activation PIN is e-mailed)
const router = new Router();

const failures = new FailureLimiter(5, 5 * 60_000);
const LOCK_ID = "first-agent";

const hasAgent = async () => !!(await UserModel.exists({ privilege: "agent" }));

router
	.route("/")
	.get(async (_req: ApiRequest, res: ApiResponse) => {
		const access = setupAccess();
		res.json({
			data: {
				needed: !(await hasAgent()),
				access: access.kind,
				reason: access.kind === "disabled" ? access.reason : undefined,
			},
		});
	})
	.post(
		[
			check("email", "Email is required").isEmail(),
			check("telephone", "Telephone is required").isMobilePhone("any"),
			check("lastName", "Lastname required").notEmpty(),
			check("firstName", "Firstname required").notEmpty(),
		],
		async (req: ApiRequest, res: ApiResponse) => {
			if (await hasAgent())
				return ErrorResponse(res, 400, "This site is already set up", "setup");

			const access = setupAccess();
			if (access.kind === "disabled")
				return ErrorResponse(
					res,
					403,
					access.reason === "token-too-short"
						? "Setup is disabled: SETUP_TOKEN must be at least 12 characters."
						: "Setup is disabled: set SETUP_TOKEN on the server to enable it.",
					"setup"
				);

			if (access.kind === "token") {
				if (failures.blocked(req.ip))
					return ErrorResponse(
						res,
						429,
						"Too many wrong setup tokens. Please try again in a few minutes.",
						"setupToken"
					);
				const given = String(req.body?.setupToken ?? "");
				if (!given)
					return ErrorResponse(
						res,
						401,
						"The setup token is required",
						"setupToken"
					);
				if (!sameSecret(given, access.token)) {
					failures.fail(req.ip);
					return ErrorResponse(
						res,
						401,
						"The setup token is wrong",
						"setupToken"
					);
				}
				failures.succeed(req.ip);
			}

			// Atomic claim: only the request whose upsert creates the lock may run setup.
			const claim = await SetupLock.updateOne(
				{ _id: LOCK_ID },
				{ $setOnInsert: { createdAt: new Date() } },
				{ upsert: true }
			);
			if (!claim.upsertedCount)
				return ErrorResponse(
					res,
					409,
					"Setup is already in progress or finished",
					"setup"
				);

			try {
				await RegisterAgent(req, res);
			} finally {
				// A failed attempt (validation, duplicate e-mail, mail error) must not lock the site out.
				if (!(await hasAgent())) await SetupLock.deleteOne({ _id: LOCK_ID });
			}
		}
	);

export default router;
