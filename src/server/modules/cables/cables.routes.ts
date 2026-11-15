import { Router } from "../../http/router";
import { check } from "express-validator";
import { buyCablesPlan, validateCableIUC } from "./cables.controller";
import { UserActive, UserAuth } from "../../middleware/auth";
import { paymentIdempotency } from "../../middleware/idempotency";

let router = new Router();

router.post(
	"/buy",
	UserAuth,
	UserActive,
	paymentIdempotency,

	[
		check("type", "Cable type required").notEmpty(),
		check("smartCardNo", "Smart card Number required").isNumeric(),
	],
	buyCablesPlan
);

router.post(
	"/validate",
	UserAuth,
	[
		check("type", "Cable type required").notEmpty(),
		check("smartCardNo", "Smart card Number required").isNumeric(),
	],
	validateCableIUC
);

export default router;
