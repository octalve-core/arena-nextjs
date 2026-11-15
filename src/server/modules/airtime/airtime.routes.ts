import { Router } from "../../http/router";
import { check, param } from "express-validator";
import { buyAirtimePlan } from "./airtime.controller";
import {
	addConversion,
	addNumber,
	declinedUpdate,
	getBankAccountName,
	getConverterHistory,
	getConverterNumber,
	getListOfBanks,
	successUpdate,
	updateNumber,
} from "./airtime-converter.controller";
import {
	UserActive,
	UserAgentAuth,
	UserAgentUserAuth,
	UserAuth,
} from "../../middleware/auth";
import { paymentIdempotency } from "../../middleware/idempotency";

let router = new Router();

router.post(
	"/buy",
	UserAuth,
	UserActive,
	paymentIdempotency,
	[
		check("network", "Network type required").notEmpty(),
		check("amount", "Amount required").isNumeric(),
		check("phone", "Phone number required").isMobilePhone("any"),
	],
	buyAirtimePlan
);

router
	.route("/converter")
	.get(UserAuth, getConverterHistory)
	.post(
		UserAuth,
		UserActive,
		UserAgentUserAuth,
		[
			check("network", "Network type required").notEmpty(),
			check("credit_mode", "Credit mode required").notEmpty(),
			check("reference", "Reference required").notEmpty(),
			check("amount", "Amount required").isNumeric(),
		],
		addConversion
	);

router
	.route("/converter/:id")
	.post(
		UserAuth,
		UserAgentAuth,
		[
			param("id", "Valid mongo id re required").isMongoId(),
			check("reason", "Reason for decline required").notEmpty(),
		],
		declinedUpdate
	)
	.put(
		UserAuth,
		UserAgentAuth,
		[param("id", "Valid mongo id re required").isMongoId()],
		successUpdate
	);

router
	.route("/converter-number")
	.get(UserAuth, getConverterNumber)
	.post(
		UserAuth,
		UserAgentAuth,
		[
			check("network", "Network type is required").notEmpty(),
			check("telephone", "Mobile number is required").isMobilePhone("any"),
		],
		addNumber
	);

router
	.route("/converter-number/:id")
	.put(
		UserAuth,
		UserAgentAuth,
		[
			param("id", "Valid mongo id re required").isMongoId(),
			check("telephone", "Mobile number required").isMobilePhone("any"),
		],
		updateNumber
	);

router
	.route("/banks")
	.get(UserAuth, getListOfBanks)
	.post(
		UserAuth,
		[
			check("bank_code", "Account bank name/code is required").isNumeric(),
			check("account_number", "Account number is required").isNumeric(),
		],
		getBankAccountName
	);

export default router;
