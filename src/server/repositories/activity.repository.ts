import { postgresActivityRepository } from "./postgres/activity";

/** The record of who did what (sign-ins, password changes, an agent suspending an account ...). */
export interface ActivityRepository {
	record(data: object): PromiseLike<any>;
}

export const activityRepository: ActivityRepository =
	postgresActivityRepository;
