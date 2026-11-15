import type { ApiRequest, ApiResponse } from "../../http/types";
import { validationResult } from "express-validator";
import { isValidObjectId } from "../../middleware/auth";
import { APIfeatures, ErrorResponse, pagination } from "../../lib/api-helpers";
import NotificationModel from "../../models/notification.model";
import UserModel from "../../models/user.model";

export const createNotify = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let { recipients, message, reply, multiple } = req.body,
			sendTo;

		if (!multiple) {
			if (!recipients)
				return ErrorResponse(res, 400, "Recipient required", "recipient");

			let checkId = isValidObjectId(recipients);

			if (!checkId) return ErrorResponse(res, 400, "Recipient id not valid");

			sendTo = await UserModel.findById(recipients).select(
				"_id privilege firstName lastName email telephone"
			);

			if (!sendTo)
				return ErrorResponse(
					res,
					400,
					"No notification receivers",
					"recipients"
				);

			if (sendTo?._id?.toString() === req?.user?._id?.toString())
				return ErrorResponse(
					res,
					400,
					"You cannot send notification to yourself",
					"recipients"
				);
		}

		let allUsers = [];
		if (multiple) {
			let users = await UserModel.find(
				req?.user?.privilege === "agent" ? {} : { privilege: "agent" }
			);
			for (let i = 0; i < users.length; i++) {
				allUsers?.push(users?.[i]?._id?.toString());
			}
		}

		try {
			var newNotification = new NotificationModel({
				user: req?.user?._id,
				recipients: !multiple ? [sendTo?._id] : allUsers,
				message,
				priority: multiple
					? req?.user?.privilege === "agent"
						? true
						: false
					: false,
			});
			await newNotification.save();
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		if (reply) {
			let checkId = isValidObjectId(reply);

			if (checkId) {
				let findReply = await NotificationModel?.findById(reply);
				if (findReply) {
					let notificationReply = await NotificationModel.findOne({
						_id: reply,
						recipients: [req?.user?._id],
						type: "notification",
					});

					if (notificationReply) {
						let noty = [...notificationReply?.isRead, req?.user?._id];
						await NotificationModel.findOneAndUpdate(
							{ _id: notificationReply?._id },
							{
								isRead: [...new Set(noty.map(item => item.toString()))],
							}
						);
					}
				}
			}
		}

		let sendNotification = await NotificationModel.findById(
			newNotification?._id
		).populate(
			"user recipients",
			"slug firstName lastName email isEmailVerified avatar privilege isVerified role active"
		);

		res.json({
			data: sendNotification,
			msg: !multiple
				? `Notification sent to ${sendTo?.firstName} ${sendTo?.lastName}`
				: req?.user?.privilege !== "agent"
					? "Notification sent to admin"
					: `Notification sent to all users`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getAllNotifications = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		req.query = {
			...req?.query,
			limit: req?.query?.limit ? req?.query?.limit : 500,
		};
		var { type } = req?.query;

		let typeArr = ["incoming", "outgoing"];

		if (!typeArr?.includes(type))
			return ErrorResponse(res, 400, "Notification type not valid", "type", [
				{
					msg: "Notification type not valid",
					param: "type",
					suggestions: typeArr,
				},
			]);
		let find: any = {
			type: "notification",
		};

		if (type === "incoming")
			find = {
				...find,
				recipients: {
					$in: [req?.user?._id?.toString()],
				},
			};
		if (type === "outgoing")
			find = {
				...find,
				user: req?.user?._id?.toString(),
			};

		let features = new APIfeatures(
			NotificationModel.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let notifications = await features.query.populate(
			"user recipients",
			"slug firstName lastName email isEmailVerified avatar privilege isVerified role active"
		);

		if (type === "incoming") {
			if (notifications.length > 0) {
				for (let i = 0; i < notifications.length; i++) {
					let noty = [...notifications?.[i]?.isDeliveredTo, req?.user?._id];
					await NotificationModel.findOneAndUpdate(
						{ _id: notifications?.[i]?._id },
						{
							isDeliveredTo: [...new Set(noty.map(item => item.toString()))],
						}
					);
				}
			}
		}

		let totalNotify = await NotificationModel.find(find);

		let paginate = pagination(
			totalNotify?.length,
			req?.query?.page,
			req?.query?.limit,
			notifications.length
		);

		res.json({
			msg: "Notifications successfully retrieved",
			data: notifications,
			paginate,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getUserNotificationAdmin = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		req.query = {
			...req?.query,
			limit: req?.query?.limit ? req?.query?.limit : 500,
		};
		let find: any = {
			recipients: req?.params?.id,
			fromAdmin: true,
		};

		let features = new APIfeatures(
			NotificationModel.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let notifications = await features.query.populate(
			"user recipients",
			"slug firstName lastName email isEmailVerified avatar privilege isVerified role active"
		);

		let totalNotify = await NotificationModel.find(find);

		let paginate = pagination(
			totalNotify?.length,
			req?.query?.page,
			req?.query?.limit,
			notifications.length
		);

		res.json({
			msg: "Notifications successfully retrieved",
			data: notifications,
			paginate,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const markAsRead = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let notification = await NotificationModel.findOne({
			_id: req.params.id,
			recipients: {
				$in: [req?.user?._id?.toString()],
			},
			type: "notification",
		});

		if (!notification) return ErrorResponse(res, 404, "Notification not found");

		if (notification) {
			let noty = [...notification?.isRead, req?.user?._id];
			await NotificationModel.findOneAndUpdate(
				{ _id: notification?._id },
				{
					isRead: [...new Set(noty.map(item => item.toString()))],
				}
			);
		}

		let reNotif = await NotificationModel.findById(req?.params?.id).populate(
			"user recipients",
			"slug firstName lastName email isEmailVerified avatar privilege isVerified role active"
		);

		return res.json({ msg: "Notification marked", data: reNotif });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const deleteNotificationsForMe = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		var notifications = await NotificationModel.updateMany(
			{
				recipients: {
					$in: [req?.user?._id?.toString()],
				},
				type: "notification",
			},
			{
				$pull: { recipients: req?.user?._id },
				// @ts-expect-error LEGACY BUG: duplicate key, only the last one takes effect (see docs/issues)
				$pull: { isRead: req?.user?._id },
				// @ts-expect-error LEGACY BUG: duplicate key, only the last one takes effect (see docs/issues)
				$pull: { isDeliveredTo: req?.user?._id },
			}
		);

		if (!notifications)
			return ErrorResponse(res, 404, "Notification not found");

		return res.json({ msg: "Notification removed" });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const markAllAsReadForMe = async (req: ApiRequest, res: ApiResponse) => {
	try {
		var notification = await NotificationModel.find({
			recipients: {
				$in: [req?.user?._id?.toString()],
			},
			type: "notification",
		});
		if (notification.length > 0) {
			for (let i = 0; i < notification.length; i++) {
				let noty = [...notification?.[i]?.isRead, req?.user?._id];
				await NotificationModel.findOneAndUpdate(
					{ _id: notification?.[i]?._id },
					{
						isRead: [...new Set(noty.map(item => item.toString()))],
					}
				);
			}
		}
		res.json({ msg: "Notifications marked read successfully" });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const markAsNotified = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let notification = await NotificationModel.findOne({
			_id: req.params.id,
			recipients: {
				$in: [req?.user?._id?.toString()],
			},
			type: "notification",
		});

		if (!notification) return ErrorResponse(res, 404, "Notification not found");

		if (notification) {
			let noty = [...notification?.isNotifiedTo, req?.user?._id];
			await NotificationModel.findOneAndUpdate(
				{ _id: notification?._id },
				{
					isNotifiedTo: [...new Set(noty.map(item => item.toString()))],
				}
			);
		}

		let reNotif = await NotificationModel.findById(req?.params?.id).populate(
			"user recipients",
			"slug firstName lastName email isEmailVerified avatar privilege isVerified role active"
		);

		return res.json({
			msg: "Notification marked as notified to",
			data: reNotif,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const deleteNotifications = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { id } = req?.params;

		let checkId = isValidObjectId(id);
		if (!checkId)
			return ErrorResponse(res, 400, "Notification not found", "id");

		let findThisIn = await NotificationModel.findOne({
			_id: id,
			domain: req?.userDomain,
		});

		if (!findThisIn)
			return ErrorResponse(res, 404, "Notification not found", "id");

		if (!["agent", "superadmin"]?.includes(req.user.privilege.toLowerCase()))
			if (findThisIn?.user?.toString() !== req?.user?._id?.toString())
				return ErrorResponse(
					res,
					400,
					"User not unauthorised to delete this notification",
					"id"
				);

		await NotificationModel.findByIdAndDelete(findThisIn?._id, { new: true });

		res.json({
			msg: "Notification successfully deleted",
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};
