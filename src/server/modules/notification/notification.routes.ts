import { Router } from "../../http/router";
import { check, param, query } from "express-validator";
import {
	createNotify,
	deleteNotifications,
	deleteNotificationsForMe,
	getAllNotifications,
	getUserNotificationAdmin,
	markAllAsReadForMe,
	markAsNotified,
	markAsRead,
} from "./notification.controller";
import { UserActive, UserAgentAuth, UserAuth } from "../../middleware/auth";

const router = new Router();

router
	.route("/")
	.get(
		UserAuth,
		[query("type", "Notification type required").notEmpty()],
		getAllNotifications
	)
	.put(UserAuth, markAllAsReadForMe)
	.post(
		UserAuth,
		UserActive,
		[check("message", "Notification message required").notEmpty()],
		createNotify
	);

router.put("/remove-for-me", UserAuth, deleteNotificationsForMe);

router
	.route("/:id")
	.patch(
		UserAuth,
		param("id", "Valid notification _id is required").isMongoId(),
		markAsRead
	)
	.put(
		UserAuth,
		param("id", "Valid notification _id is required").isMongoId(),
		markAsNotified
	)
	.delete(
		UserAuth,
		param("id", "Valid notification _id is required").isMongoId(),
		deleteNotifications
	)
	.get(
		UserAuth,
		UserAgentAuth,
		param("id", "Valid notification _id is required").isMongoId(),
		getUserNotificationAdmin
	);

export default router;
