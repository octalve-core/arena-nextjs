import { Router } from "../../http/router";
import { body, query, check } from "express-validator";
import {
	addUserTransaction,
	deleteMultipleTransaction,
	deleteTransaction,
	failedMultipleTransaction,
	failTransaction,
	findTransactionsStat,
	getDataTransactions,
	getDataTransactionsStat,
	getSalesReport,
	getTransactions,
	getTransactionsStat,
	manageTransactionWebhook,
	successMultipleTransaction,
	successTransaction,
} from "./transactions.controller";
import { UserAgentAuth, UserAuth } from "../../middleware/auth";

let router = new Router();

router
	.route("/")
	.get(
		UserAuth,
		[query("type", "Transaction type is required").notEmpty()],
		getTransactions
	)
	// ISS-0047: deleting a transaction is the agent's (the app's own screens use /mark-delete). A customer who
	// could delete a charged purchase that is still pending was refunded while the provider could still deliver
	// it, and the single-delete route below checked ownership the wrong way round.
	.put(
		UserAuth,
		UserAgentAuth,
		[body("id", "Transaction id(s) is required").isArray()],
		deleteMultipleTransaction
	)
	.post(
		UserAuth,
		UserAgentAuth,
		[
			check("user", "User id(s) is required").isMongoId(),
			check("category", "Transaction category is required").notEmpty(),
		],
		addUserTransaction
	);

router
	.route("/mark-delete")
	.put(
		UserAuth,
		UserAgentAuth,
		[body("id", "Transaction id(s) is required").isArray()],
		deleteMultipleTransaction
	);

router
	.route("/mark-success")
	.put(
		UserAuth,
		UserAgentAuth,
		[body("id", "Transaction id(s) is required").isArray()],
		successMultipleTransaction
	);

router
	.route("/mark-fail")
	.put(
		UserAuth,
		UserAgentAuth,
		[body("id", "Transaction id(s) is required").isArray()],
		failedMultipleTransaction
	);

router
	.route("/data")
	.get(UserAuth, UserAgentAuth, getDataTransactions)
	.patch(UserAuth, UserAgentAuth, getDataTransactionsStat);

router
	.route("/sales-report")
	.get(
		UserAuth,
		UserAgentAuth,
		[
			query("period", "Choose day, month or year")
				.isString()
				.bail()
				.isIn(["day", "month", "year"]),
			query("date", "A date is required").isString().bail().notEmpty(),
			query("page", "Page must be a number from 1")
				.optional()
				.isInt({ min: 1, max: 1_000_000 }),
			query("limit", "Limit must be a number from 1 to 100")
				.optional()
				.isInt({ min: 1, max: 100 }),
		],
		getSalesReport
	);

router
	.route("/manage-transactions")
	.get(UserAuth, UserAgentAuth, getTransactionsStat)
	.post(UserAuth, UserAgentAuth, findTransactionsStat);

router.route("/:id").put(UserAuth, UserAgentAuth, deleteTransaction);

router.route("/manage-transaction-webhook").post(manageTransactionWebhook);

router
	.route("/:id/mark-delete")
	.put(UserAuth, UserAgentAuth, deleteTransaction);

router
	.route("/:id/mark-success")
	.put(UserAuth, UserAgentAuth, successTransaction);

router.route("/:id/mark-fail").put(UserAuth, UserAgentAuth, failTransaction);

export default router;
