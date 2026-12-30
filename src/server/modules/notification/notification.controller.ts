import type { ApiRequest, ApiResponse } from "../../http/types";
import { validationResult } from "express-validator";
import { isValidObjectId } from "../../middleware/auth";
import { ErrorResponse, pagination } from "../../lib/api-helpers";
import { notificationRepository } from "../../repositories/notification.repository";
import { userRepository } from "../../repositories/user.repository";
import { isDisabledStaff, isEmployee, mayDo } from "../../../shared/staff";

export const createNotify = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let { recipients, message, reply, multiple } = req.body,
			sendTo;

		if (multiple && !mayDo(req?.user, "notify-everyone"))
			return ErrorResponse(
				res,
				403,
				"Your role does not include notifying everyone",
				"multiple"
			);

		if (!multiple) {
			if (!recipients)
				return ErrorResponse(res, 400, "Recipient required", "recipient");

			let checkId = isValidObjectId(recipients);

			if (!checkId) return ErrorResponse(res, 400, "Recipient id not valid");

			sendTo = await userRepository.findById(recipients);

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
			let users = await userRepository.findByPrivilege(
				req?.user?.privilege === "agent" ? undefined : "agent"
			);
			// what a customer writes "to the admin" is for the administrators and customer support
			if (req?.user?.privilege !== "agent")
				users = users.filter(
					agent =>
						!isDisabledStaff(agent) &&
						(!isEmployee(agent) || agent?.staffRole === "support")
				);
			for (let i = 0; i < users.length; i++) {
				allUsers?.push(users?.[i]?._id?.toString());
			}
		}

		try {
			var newNotification = await notificationRepository.create({
				user: req?.user?._id,
				recipients: !multiple ? [sendTo?._id] : allUsers,
				message,
				fromAdmin: req?.user?.privilege === "agent",
				priority: multiple
					? req?.user?.privilege === "agent"
						? true
						: false
					: false,
			});
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		if (reply) {
			let checkId = isValidObjectId(reply);

			if (checkId) {
				let findReply = await notificationRepository.findById(reply);
				if (findReply) {
					let notificationReply = await notificationRepository.findSentOnlyTo(
						reply,
						req?.user?._id
					);

					if (notificationReply) {
						await notificationRepository.addReader(
							notificationReply,
							"isRead",
							req?.user?._id
						);
					}
				}
			}
		}

		let sendNotification = await notificationRepository.findWithPeople(
			newNotification?._id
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
		let { data: notifications, total } =
			type === "incoming"
				? await notificationRepository.pageIncoming(req?.user?._id, req?.query)
				: await notificationRepository.pageOutgoing(req?.user?._id, req?.query);

		if (type === "incoming") {
			if (notifications.length > 0) {
				for (let i = 0; i < notifications.length; i++) {
					await notificationRepository.addReader(
						notifications[i],
						"isDeliveredTo",
						req?.user?._id
					);
				}
			}
		}

		let paginate = pagination(
			total,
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
		let { data: notifications, total } =
			await notificationRepository.pageForRecipient(
				req?.params?.id,
				req?.query
			);

		let paginate = pagination(
			total,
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

		let notification = await notificationRepository.findAddressedTo(
			req.params.id,
			req?.user?._id
		);

		if (!notification) return ErrorResponse(res, 404, "Notification not found");

		if (notification) {
			await notificationRepository.addReader(
				notification,
				"isRead",
				req?.user?._id
			);
		}

		let reNotif = await notificationRepository.findWithPeople(req?.params?.id);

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
		var notifications = await notificationRepository.removeFor(req?.user?._id);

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
		var notification = await notificationRepository.allAddressedTo(
			req?.user?._id
		);
		if (notification.length > 0) {
			for (let i = 0; i < notification.length; i++) {
				await notificationRepository.addReader(
					notification[i],
					"isRead",
					req?.user?._id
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

		let notification = await notificationRepository.findAddressedTo(
			req.params.id,
			req?.user?._id
		);

		if (!notification) return ErrorResponse(res, 404, "Notification not found");

		if (notification) {
			await notificationRepository.addReader(
				notification,
				"isNotifiedTo",
				req?.user?._id
			);
		}

		let reNotif = await notificationRepository.findWithPeople(req?.params?.id);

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

		let findThisIn = await notificationRepository.findInDomain(
			id,
			req?.userDomain
		);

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

		await notificationRepository.remove(findThisIn?._id);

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
