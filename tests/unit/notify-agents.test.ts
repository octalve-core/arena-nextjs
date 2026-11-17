import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({
	users: [] as any[],
	created: [] as any[],
}));

vi.mock("@/server/repositories/user.repository", () => ({
	userRepository: {
		findByPrivilege: async (privilege?: string) =>
			s.users.filter(u => !privilege || u.privilege === privilege),
	},
}));
vi.mock("@/server/repositories/notification.repository", () => ({
	notificationRepository: {
		create: async (data: any) => {
			s.created.push(data);
			return data;
		},
	},
}));

import { notifyAgents } from "@/server/modules/notification/notify-agents";

beforeEach(() => {
	s.created = [];
	s.users = [
		{ _id: "owner", privilege: "agent", isAdmin: false }, // the first agent is not an "admin"
		{ _id: "second", privilege: "agent", isAdmin: true },
		{ _id: "tunde", privilege: "user", isAdmin: false },
		{ _id: "kemi", privilege: "reseller", isAdmin: false },
	];
});

describe("telling the agents about a customer's request", () => {
	it("reaches every agent, whether or not they are an administrator", async () => {
		await notifyAgents({ from: "tunde", message: "asked to convert airtime" });
		expect(s.created).toHaveLength(1);
		expect([...s.created[0].recipients].sort()).toEqual(["owner", "second"]);
	});

	it("never reaches a customer, and is marked as needing attention", async () => {
		await notifyAgents({ from: "tunde", message: "asked to convert airtime" });
		expect(s.created[0].recipients).not.toContain("tunde");
		expect(s.created[0].recipients).not.toContain("kemi");
		expect(s.created[0]).toMatchObject({
			user: "tunde",
			message: "asked to convert airtime",
			priority: true,
		});
	});

	it("still records the notice when no agent exists yet", async () => {
		s.users = [{ _id: "tunde", privilege: "user" }];
		await notifyAgents({ from: "tunde", message: "hello" });
		expect(s.created[0].recipients).toEqual([]);
	});
});
