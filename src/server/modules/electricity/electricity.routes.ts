import { Router } from "../../http/router";
import { check } from "express-validator";
import { buyElectricyPlan, validateMeterNo } from "./electricity.controller";
import { UserActive, UserAuth } from "../../middleware/auth";
import { paymentIdempotency } from "../../middleware/idempotency";

let router = new Router();

router.post(
	"/buy",
	UserAuth,
	UserActive,
	paymentIdempotency,

	[
		check("type", "Electricity type required").notEmpty(),
		check("disco", "Disco code required").notEmpty(),
		check("meterNo", "Meter Number required").isNumeric(),
		check("phoneNumber", "Phone number required").isMobilePhone("any"),
		check("amount", "Amount required").isNumeric(),
	],
	buyElectricyPlan
);

router.post(
	"/validate",
	UserAuth,
	[
		check("type", "Electricity type required").notEmpty(),
		check("disco", "Disco code required").notEmpty(),
		check("meterNo", "Meter Number required").isNumeric(),
	],
	validateMeterNo
);

export default router;
