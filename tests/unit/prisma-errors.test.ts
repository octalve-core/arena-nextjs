import { describe, expect, it } from "vitest";
import { cleanPrismaError, isPrismaError } from "@/server/lib/prisma-errors";

const leaky =
	'\nInvalid `prisma.user.create()` invocation in\n/srv/app/src/server/x.ts:12:3\n\n  → data: { password: "S3cretHash" }\n\nArgument `message` is missing.';

const error = (name: string, message: string, code?: string) =>
	Object.assign(new Error(message), { name, code, meta: { keep: "this" } });

describe("cleanPrismaError", () => {
	it("recognises Prisma's errors and no others", () => {
		expect(isPrismaError(error("PrismaClientValidationError", "x"))).toBe(true);
		expect(isPrismaError(new Error("x"))).toBe(false);
		expect(isPrismaError(null)).toBe(false);
		expect(isPrismaError("PrismaClientKnownRequestError")).toBe(false);
	});

	it("says which fields are missing and nothing of the source or the data", () => {
		const e = cleanPrismaError(error("PrismaClientValidationError", leaky));
		expect(e.message).toBe("message is required");
		expect(e.message + e.stack).not.toMatch(/S3cretHash|\/srv\/app|invocation/);
	});

	it("names several missing fields", () => {
		const e = cleanPrismaError(
			error(
				"PrismaClientValidationError",
				"Argument `a` is missing.\nArgument `b` is missing."
			)
		);
		expect(e.message).toBe("a, b are required");
	});

	it("a validation error with no missing field is just not valid", () => {
		expect(
			cleanPrismaError(
				error("PrismaClientValidationError", leaky.replace("message", ""))
			).message
		).toBe("The record is not valid");
	});

	it.each([
		["P2002", "That value is already in use"],
		["P2003", "The change conflicts with a record this one is tied to"],
		["P2025", "The record was not found"],
		["P2034", "The change conflicted with another one; try again"],
		["P2010", "The database could not complete the request"],
	])("a known request error %s", (code, sentence) => {
		const e = cleanPrismaError(
			error("PrismaClientKnownRequestError", leaky, code)
		);
		expect(e.message).toBe(sentence);
		expect(e.code).toBe(code); // retries and duplicate checks read the code
		expect((e as any).meta).toEqual({ keep: "this" });
		expect(e.stack).not.toMatch(/S3cretHash|\/srv\/app/);
	});

	it("an unreachable database says so, whatever the address was", () => {
		const e = cleanPrismaError(
			error(
				"PrismaClientInitializationError",
				"Can't reach postgresql://arena:pw@db.example:5432"
			)
		);
		expect(e.message).toBe("The database is unavailable");
	});

	it("leaves every other error as it was", () => {
		const other = new Error("Path `message` is required");
		expect(cleanPrismaError(other)).toBe(other);
		expect(other.message).toBe("Path `message` is required");
	});
});
