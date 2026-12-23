import { postgresNotificationRepository } from "./postgres/notification";

/** The lists a notification keeps of the people it was shown, delivered or notified to. */
export type NotificationReaders = "isRead" | "isDeliveredTo" | "isNotifiedTo";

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

export const notificationRepository: NotificationRepository =
	postgresNotificationRepository;
