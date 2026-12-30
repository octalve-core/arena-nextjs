import { notificationRepository } from "../../repositories/notification.repository";
import { userRepository } from "../../repositories/user.repository";
import { isDisabledStaff, isEmployee } from "../../../shared/staff";

/**
 * Tell every agent about something a customer did (a request that needs an answer). Agents are found by
 * privilege, the same way for every kind of request: an earlier version looked for `isAdmin` in one place, which
 * the first agent does not have, so nobody was told. Employees are left out: answering these requests is not in any
 * employee's role (ADR 0017).
 */
export const notifyAgents = async (details: {
	from: unknown;
	message: string;
}) => {
	const agents = (await userRepository.findByPrivilege("agent")).filter(
		agent => !isEmployee(agent) && !isDisabledStaff(agent)
	);
	return notificationRepository.create({
		user: details.from,
		recipients: agents.map(agent => agent._id).reverse(),
		message: details.message,
		priority: true,
	});
};
