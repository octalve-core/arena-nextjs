import { Router } from "../../http/router";
import { check, param } from "express-validator";
import {
	buyEducationPlan,
	createEducationPlan,
	deleteEducationPlan,
	getEducationPlans,
	updateEducationPlan,
	validateEducation,
} from "./education.controller";
import { UserActive, UserAgentAuth, UserAuth } from "../../middleware/auth";
import { paymentIdempotency } from "../../middleware/idempotency";

let router = new Router();

router
	.route("/")
	.get(UserAuth, getEducationPlans)
	.post(
		UserAuth,
		UserActive,
		UserAgentAuth,
		[
			check("type", "Type required").notEmpty(),
			check("price", "Price required").isNumeric(),
			check("image", "Electricity image is required").isObject(),
			check("image.id", "Electricity image id is required").notEmpty(),
			check("image.url", "Electricity image url is required").notEmpty(),
			check("image.format", "Image format is required").notEmpty(),
			check("image.type", "Image type is required").notEmpty(),
		],
		createEducationPlan
	);

router.post(
	"/buy",
	UserAuth,
	UserActive,
	paymentIdempotency,
	[
		check("numberOfPin", "Number of pin required").isNumeric(),
		check("type", "Type required").notEmpty(),
	],
	buyEducationPlan
);

router.post(
	"/validate",
	UserAuth,
	UserActive,
	[
		check("subType", "Education subType required").notEmpty(),
		check("jambID", "JambID required").notEmpty(),
		check("type", "Type required").notEmpty(),
	],
	validateEducation
);

router
	.route("/:id")
	.put(
		UserAuth,
		UserAuth,
		UserActive,
		UserAgentAuth,
		[
			param("id", "Valid mongo id required").isMongoId(),
			check("price", "Price required").isNumeric(),
		],
		updateEducationPlan
	)
	.delete(
		UserAuth,
		UserAuth,
		UserActive,
		UserAgentAuth,
		[param("id", "Valid mongo id required").isMongoId()],
		deleteEducationPlan
	);

export default router;
