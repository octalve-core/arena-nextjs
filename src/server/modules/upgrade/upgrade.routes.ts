import { Router } from "../../http/router";
import { check, param } from "express-validator";
import {
	approveBecomeAnAgentTopUser,
	becomeAnAgentTopUser,
	declineBecomeAnAgentTopUser,
	getBecomeAnAgentTopUser,
} from "./upgrade.controller";
import {
	UserAgentAuth,
	UserAgentUserAuth,
	UserAuth,
} from "../../middleware/auth";

let router = new Router();

router
	.route("/")
	.get(UserAuth, UserAgentAuth, getBecomeAnAgentTopUser)
	.post(
		UserAuth,
		UserAgentUserAuth,
		[
			check("businessName", "Business name required").notEmpty(),
			check("stateOfResidence", "State of residence required").notEmpty(),
			check("privilege", "Privilege is required").notEmpty(),
		],
		becomeAnAgentTopUser
	);

router
	.route("/:id/approve")
	.post(
		UserAuth,
		UserAgentAuth,
		[param("id", "Valid data plan id required").isMongoId()],
		approveBecomeAnAgentTopUser
	);

router
	.route("/:id/decline")
	.post(
		UserAuth,
		UserAgentAuth,
		[param("id", "Valid data plan id required").isMongoId()],
		declineBecomeAnAgentTopUser
	);

export default router;
