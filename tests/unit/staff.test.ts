import { describe, expect, it } from "vitest";
import { pageRegistry } from "@/client/shell/pageRegistry";
import { folderFor } from "@/client/shell/pageName";
import { EVERY_EMPLOYEE, mayOpen, STAFF_ROLES } from "@/shared/staff";

describe("staff roles and the screens", () => {
	it("name only pages that exist", () => {
		const pages = [
			...EVERY_EMPLOYEE.pages,
			...Object.values(STAFF_ROLES).flatMap(role => role.pages),
		];
		for (const page of pages)
			expect(
				pageRegistry[`agent/${page}`] ?? pageRegistry[`agent/${page}/index`],
				page
			).toBeTruthy();
	});

	it("open Administration to administrators only", () => {
		for (const page of ["administration", "administration/employees"]) {
			expect(mayOpen({ privilege: "agent" }, page)).toBe(true);
			for (const staffRole of Object.keys(STAFF_ROLES))
				expect(mayOpen({ privilege: "agent", staffRole }, page)).toBe(false);
		}
	});

	it("show the legal pages to everybody, signed in or not", () => {
		for (const page of ["terms", "privacy"])
			for (const user of [null, { privilege: "agent" }, { privilege: "user" }])
				expect(folderFor(page, user)).toBe("guest");
	});
});
