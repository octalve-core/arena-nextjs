import { notificationRepository } from "../../repositories/notification.repository";
import { userRepository } from "../../repositories/user.repository";

/**
 * Tell every agent about something a customer did (a request that needs an answer). Agents are found by
 * privilege, the same way for every kind of request: an earlier version looked for `isAdmin` in one place, which
 * the first agent does not have, so nobody was told.
 */
export const notifyAgents = async (details: {
	from: unknown;
	message: string;
}) => {
	const agents = await userRepository.findByPrivilege("agent");
	return notificationRepository.create({
		user: details.from,
		recipients: agents.map(agent => agent._id).reverse(),
		message: details.message,
		priority: true,
	});
};
