import type { ApiRequest } from "../http/types";
import { logError } from "../lib/logger";
import { activityRepository } from "../repositories/activity.repository";

/**
 * Writes down who did something that affects other people's money or access. Called after the thing is done, so a
 * failure to write the line is logged and never turned into an error for something that did happen.
 */
export const recordAction = async (
	req: ApiRequest,
	action: { message: string; reference?: unknown; IdPath: string }
): Promise<void> => {
	try {
		await activityRepository.record({
			...action,
			user: req?.user?._id,
			domain: req?.userDomain,
			deviceProperties: req?.deviceInfo,
			isAdmin: true,
		});
	} catch (error) {
		logError("activity.record_failed", error, { message: action.message });
	}
};
