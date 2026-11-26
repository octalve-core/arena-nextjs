import NotificationModel from "../models/notification.model";
import { inSession } from "../lib/transaction";
import { paged } from "./paging";
import { byStore } from "../lib/data-store";
import { postgresNotificationRepository } from "./postgres/notification";

/** What is shown about the people on a notification. */
const PEOPLE =
	"slug firstName lastName email isEmailVerified avatar privilege isVerified role active";

/** The lists a notification keeps of the people it was shown, delivered or notified to. */
export type NotificationReaders = "isRead" | "isDeliveredTo" | "isNotifiedTo";

const addressedTo = (userId: unknown) => ({
	recipients: { $in: [String(userId)] },
	type: "notification",
});

const pageOf = async (
	find: object,
	requestQuery: Record<string, unknown> | undefined
) => {
	const data = await paged(
		NotificationModel.find(find),
		requestQuery,
		"-createdAt"
	).populate("user recipients", PEOPLE);
	const total = await NotificationModel.countDocuments(find);
	return { data, total };
};

/** What the notification repository does, whichever database answers (tests/contracts/notification-repository.contract.ts). */
export interface NotificationRepository {
	create(data: object): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	findWithPeople(id: unknown): PromiseLike<any>;
	findAddressedTo(id: unknown, userId: unknown): PromiseLike<any>;
	findSentOnlyTo(id: unknown, userId: unknown): PromiseLike<any>;
	allAddressedTo(userId: unknown): PromiseLike<any[]>;
	pageIncoming(
		userId: unknown,
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	pageOutgoing(
		userId: unknown,
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	pageForRecipient(
		userId: unknown,
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	addReader(
		notification: { _id?: unknown } & Partial<
			Record<NotificationReaders, unknown[]>
		>,
		list: NotificationReaders,
		userId: unknown
	): PromiseLike<any>;
	removeFor(userId: unknown): PromiseLike<any>;
	findInDomain(id: unknown, domain: string): PromiseLike<any>;
}

const mongoNotification: NotificationRepository = {
	create: async (data: object) => {
		const doc = new NotificationModel(data);
		await doc.save(inSession());
		return doc;
	},
	remove: (id: unknown) => NotificationModel.findByIdAndDelete(id, inSession()),
	findById: (id: unknown) => NotificationModel.findById(id),
	/** The notification with who sent it and who it went to. */
	findWithPeople: (id: unknown) =>
		NotificationModel.findById(id).populate("user recipients", PEOPLE),
	/** The notification, when it was sent to this person. */
	findAddressedTo: (id: unknown, userId: unknown) =>
		NotificationModel.findOne({ _id: id, ...addressedTo(userId) }),
	/** The notification, when it was sent to this person ALONE (what a reply answers). */
	findSentOnlyTo: (id: unknown, userId: unknown) =>
		NotificationModel.findOne({
			_id: id,
			recipients: [userId],
			type: "notification",
		}),
	/** Everything sent to the person. */
	allAddressedTo: (userId: unknown) =>
		NotificationModel.find(addressedTo(userId)),
	/** What was sent to the person, newest first, with how many in all. */
	pageIncoming: (
		userId: unknown,
		requestQuery: Record<string, unknown> | undefined
	) => pageOf(addressedTo(userId), requestQuery),
	/** What the person sent. */
	pageOutgoing: (
		userId: unknown,
		requestQuery: Record<string, unknown> | undefined
	) => pageOf({ type: "notification", user: String(userId) }, requestQuery),
	/**
	 * What an agent sees about a person: the notifications that went to them. (It was meant to be only those the
	 * agent sent: ISS-0048.)
	 */
	pageForRecipient: (
		userId: unknown,
		requestQuery: Record<string, unknown> | undefined
	) => pageOf({ recipients: userId, fromAdmin: true }, requestQuery),
	/** Adds the person to one of the notification's lists, once. */
	addReader: (
		notification: { _id?: unknown } & Partial<
			Record<NotificationReaders, unknown[]>
		>,
		list: NotificationReaders,
		userId: unknown
	) => {
		const people = [...(notification?.[list] ?? []), userId];
		return NotificationModel.findOneAndUpdate(
			{ _id: notification?._id },
			{ [list]: [...new Set(people.map(item => String(item)))] }
		);
	},
	/** Takes the person out of every notification sent to them (and out of its lists). */
	removeFor: (userId: unknown) =>
		NotificationModel.updateMany(addressedTo(userId), {
			// one $pull with all three arrays (three `$pull` keys in one literal: only the last one applied)
			$pull: { recipients: userId, isRead: userId, isDeliveredTo: userId },
		}),
	findInDomain: (id: unknown, domain: string) =>
		NotificationModel.findOne({ _id: id, domain }),
};

export const notificationRepository: NotificationRepository = byStore({
	mongo: mongoNotification,
	postgres: postgresNotificationRepository,
});
