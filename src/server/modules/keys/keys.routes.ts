import { Router } from "../../http/router";
import {
	addWebookApikey,
	fetchApikey,
	generateApikey,
	removeWebookApikey,
} from "./keys.controller";
import { UserActive, UserAuth } from "../../middleware/auth";
import { check } from "express-validator";

let router = new Router();

router
	.route("/")
	.post(UserAuth, UserActive, generateApikey)
	.get(UserAuth, UserActive, fetchApikey);

router
	.route("/webhook")
	.post(
		UserAuth,
		UserActive,
		[check("webhook", "Valid webhook url is required").isURL()],
		addWebookApikey
	)
	.put(UserAuth, UserActive, removeWebookApikey);

export default router;
