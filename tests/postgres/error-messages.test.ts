// What a failed query says (stage 3.4): the real client, the real constraints, and a secret in the data that is
// refused. Nothing of the source, the statement or the data may come back in the message the controllers send on.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	insertUser,
	insertWallet,
	newId,
	resetDatabase,
} from "../support/postgres";

let prisma: ReturnType<typeof import("@/server/lib/prisma").getPrisma>;
let disconnectPrisma: typeof import("@/server/lib/prisma").disconnectPrisma;

beforeAll(async () => {
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
	prisma = (await import("@/server/lib/prisma")).getPrisma();
});
afterAll(async () => disconnectPrisma());
beforeEach(resetDatabase);

const SECRET = "S3cretHash-do-not-leak";
const caught = async (work: () => Promise<unknown>) => {
	try {
		await work();
	} catch (error: any) {
		return error;
	}
	throw new Error("expected a failure");
};
// The message (what a controller sends) holds nothing of the source, the statement, the data or an address; the stack
// (the server's own log) has its frames, and still not the data or the statement.
const clean = (e: Error) => {
	expect(e.message).not.toMatch(
		new RegExp(
			`${SECRET}|invocation|/home/|/src/|postgresql://|users_email_key`
		)
	);
	expect(e.stack).not.toMatch(new RegExp(`${SECRET}|invocation`));
};

describe("a failed query on the real client", () => {
	it("a missing field is named, and the data written is not repeated", async () => {
		const e = await caught(() =>
			(prisma as any).notification.create({
				data: { id: newId(), password: SECRET },
			})
		);
		expect(e.message).toBe("message is required");
		clean(e);
	});

	it("a duplicate keeps its code and its constraint in meta, and says only that the value is in use", async () => {
		const a = await insertUser({ email: "dup@example.test" });
		const e = await caught(() =>
			(prisma as any).user.create({
				data: {
					id: newId(),
					firstName: "B",
					lastName: "B",
					email: a.email,
					telephone: "0800000001",
					bvn: "20000000001",
					password: SECRET,
				},
			})
		);
		expect(e.code).toBe("P2002");
		expect(e.message).toBe("That value is already in use");
		expect(JSON.stringify(e.meta)).toContain("users_email_key");
		clean(e);
	});

	it("inside a transaction, a refused reference says so without the statement", async () => {
		const e = await caught(() =>
			(prisma as any).$transaction(async (tx: any) =>
				tx.wallet.create({
					data: { id: newId(), wallet_id: SECRET, userId: newId() },
				})
			)
		);
		expect(e.code).toBe("P2003");
		expect(e.message).toBe(
			"The change conflicts with a record this one is tied to"
		);
		clean(e);
	});

	it("a raw statement that fails does not repeat its text", async () => {
		const e = await caught(() =>
			(prisma as any).$executeRawUnsafe(
				`UPDATE no_such_table SET a = '${SECRET}'`
			)
		);
		expect(e.message).toBe("The database could not complete the request");
		clean(e);
	});

	it("a failure that is expected is still recognised by its code (a wallet that exists)", async () => {
		const w = await insertWallet();
		const e = await caught(() =>
			(prisma as any).wallet.create({
				data: { id: newId(), wallet_id: "another", userId: w.userId },
			})
		);
		expect(e.code).toBe("P2002");
	});
});
