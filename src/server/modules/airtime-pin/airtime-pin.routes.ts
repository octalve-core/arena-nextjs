import { Router } from "../../http/router";
import { UserActive, UserAuth } from "../../middleware/auth";
import { check } from "express-validator";
import { generateAirtimePin } from "../airtime/airtime.controller";

let router = new Router();

router
	.route("/buy")
	.post(
		UserAuth,
		UserActive,
		[
			check("amount", "Amount is required").isNumeric(),
			check("quantity", "Quantity to be generated is required").isNumeric(),
			check("network", "Network is required").notEmpty(),
			check("name", "Name on card is required").notEmpty(),
		],
		generateAirtimePin
	);

export default router;
