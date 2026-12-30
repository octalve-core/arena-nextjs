import { body, param, validationResult } from "express-validator";
import type { ApiRequest, ApiResponse } from "../../http/types";
import { Router } from "../../http/router";
import { ErrorResponse } from "../../lib/api-helpers";
import { respondServiceError, ServiceError } from "../../lib/service-error";
import { UserAgentAuth, UserAuth } from "../../middleware/auth";
import { recordAction } from "../../services/activity-log";
import { staffRoleLabel } from "../../../shared/staff";
import {
	changeRole,
	createStaff,
	listStaff,
	setStaffActive,
} from "./staff.service";

// Administration (ADR 0017): who works for the site and what each may do. Administrators only: none of these routes is
// in a role's list (src/shared/staff.ts), so the sign-in check refuses every employee before the handler runs.
//   GET   /api/v1/staff            everyone who works for the site
//   POST  /api/v1/staff            a new account; its activation code is e-mailed
//   PUT   /api/v1/staff/:id/role   change what somebody may do
//   PUT   /api/v1/staff/:id/access switch an account off or back on
const router = new Router();

/** The app only, valid input only, and a refusal answered in the API's usual shape. */
const handle =
	(work: (req: ApiRequest, res: ApiResponse) => Promise<unknown>) =>
	async (req: ApiRequest, res: ApiResponse) => {
		try {
			if (req.userAuth === "api")
				return ErrorResponse(
					res,
					400,
					"This service is not available for api channel",
					"auth"
				);
			const errors = validationResult(req);
			if (!errors.isEmpty())
				return res.status(400).json({ error: errors.array() });
			await work(req, res);
		} catch (error) {
			if (error instanceof ServiceError) return respondServiceError(res, error);
			return res.status(500).json({
				error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
			});
		}
	};

const nameOf = (person: { firstName: string; lastName: string }) =>
	`${person.lastName} ${person.firstName}`;

const text = (field: string, message: string, max = 60) =>
	body(field, message).isString().bail().trim().isLength({ min: 1, max });

const staffId = param("id", "Valid staff id is required").isMongoId();

router
	.route("/")
	.get(
		UserAuth,
		UserAgentAuth,
		handle(async (req, res) =>
			res.json({ data: await listStaff(req.user._id) })
		)
	)
	.post(
		UserAuth,
		UserAgentAuth,
		[
			text("firstName", "First name is required"),
			text("lastName", "Last name is required"),
			body("email", "A valid email is required").isString().bail().isEmail(),
			// the form a customer's number has, which the wallet number is made from
			body("telephone", "Telephone number should be 11 digits, starting with 0")
				.isString()
				.bail()
				.trim()
				.matches(/^0\d{10}$/),
			body("role", "Choose a role").isString().bail().notEmpty(),
		],
		handle(async (req, res) => {
			const { firstName, lastName, email, telephone, role } = req.body;
			const data = await createStaff(
				{ firstName, lastName, email, telephone, role },
				req.user._id
			);
			await recordAction(req, {
				message: `created staff account for ${nameOf(data)} (${staffRoleLabel(data.staffRole)})`,
				reference: data._id,
				IdPath: "User",
			});
			res.json({
				msg: `Account created. An activation code was sent to ${data.email}`,
				data,
			});
		})
	);

router.route("/:id/role").put(
	UserAuth,
	UserAgentAuth,
	[staffId, body("role", "Choose a role").isString().bail().notEmpty()],
	handle(async (req, res) => {
		const data = await changeRole(req.params.id, req.body.role, req.user._id);
		await recordAction(req, {
			message: `changed ${nameOf(data)}'s role to ${staffRoleLabel(data.staffRole)}`,
			reference: data._id,
			IdPath: "User",
		});
		res.json({
			msg: `${nameOf(data)} is now: ${staffRoleLabel(data.staffRole)}`,
			data,
		});
	})
);

router.route("/:id/access").put(
	UserAuth,
	UserAgentAuth,
	[
		staffId,
		body("active", "Say whether the account is on").isBoolean({ strict: true }),
	],
	handle(async (req, res) => {
		const active: boolean = req.body.active;
		const data = await setStaffActive(req.params.id, active, req.user._id);
		const done = active ? "enabled" : "disabled";
		await recordAction(req, {
			message: `${done} ${nameOf(data)}'s staff account`,
			reference: data._id,
			IdPath: "User",
		});
		res.json({ msg: `${nameOf(data)}'s account is ${done}`, data });
	})
);

export default router;
