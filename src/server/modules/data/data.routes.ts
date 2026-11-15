import { Router } from "../../http/router";
import { check } from "express-validator";
import {
	buyDataPlan,
	createDataPlan,
	deleteDataPlan,
	getNormalDataPlans,
	updateDataPlan,
} from "./data.controller";
import { UserActive, UserAgentAuth, UserAuth } from "../../middleware/auth";
import { paymentIdempotency } from "../../middleware/idempotency";

let router = new Router();

router
	.route("/")
	.get(UserAuth, getNormalDataPlans)
	.post(
		UserAuth,
		UserAgentAuth,
		[
			check("network", "Network type required").notEmpty(),
			check("planId", "Plan type required").isNumeric(),
			check("price", "Price required").isNumeric(),
		],
		createDataPlan
	);

router.post(
	"/buy",
	UserAuth,
	UserActive,
	paymentIdempotency,

	[
		check("network", "Network type required").notEmpty(),
		check("planId", "Plan type required").isNumeric(),
		check("phone", "Phone number required").isMobilePhone("any"),
	],
	buyDataPlan
);

router
	.route("/:id")
	.put(
		UserAuth,
		UserAgentAuth,
		[
			check("id", "Valid data plan id required").isMongoId(),
			check("price", "Price required").isNumeric("any" as any),
		],
		updateDataPlan
	)
	.delete(
		UserAuth,
		UserAgentAuth,
		[check("id", "Valid data plan id required").isMongoId()],
		deleteDataPlan
	);

export default router;
