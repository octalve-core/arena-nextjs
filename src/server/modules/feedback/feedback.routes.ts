import { Router } from "../../http/router";
import { check } from "express-validator";

import { createMessage, getAllMessages } from "./feedback.controller";
import { UserAgentAuth, UserAuth } from "../../middleware/auth";

const router = new Router();

router
	.route("/")
	.get(UserAuth, UserAgentAuth, getAllMessages)
	.post(
		[
			check("fullname", "Fullname is required").notEmpty(),
			check("email", "Valid email is required").isEmail(),
			check("message", "Message is required").notEmpty(),
		],
		createMessage
	);

export default router;
