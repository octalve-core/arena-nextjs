import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, insertUser, newId, resetDatabase } from "../support/postgres";
import {
	userRepositoryContract,
	type UserWorld,
} from "../contracts/user-repository.contract";

// The user repository on PostgreSQL: the same cases as MongoDB's, then what only SQL adds or must refuse.
let repo: UserWorld["repo"];
let disconnectPrisma: () => Promise<void>;
let n = 0;

const world: UserWorld = {
	get repo() {
		return repo;
	},
	newWallet: async (user, walletId) =>
		(
			await db.wallet.create({
				data: {
					id: newId(),
					userId: user,
					wallet_id: walletId,
					wallet_pin: "$2a$pin",
				},
			})
		).id,
	newContent: async user =>
		(
			await db.content.create({
				data: {
					id: newId(),
					userId: user,
					url: "https://img.example.test/a.jpg",
					assetId: `asset${++n}`,
					type: "image",
					format: "jpg",
				},
			})
		).id,
	backdate: async (id, createdAt) => {
		await db.user.update({ where: { id: String(id) }, data: { createdAt } });
	},
	countUsers: () => db.user.count(),
	countWallets: () => db.wallet.count(),
};

beforeAll(async () => {
	({ userRepository: repo } =
		await import("@/server/repositories/user.repository"));
	({ disconnectPrisma } = await import("@/server/lib/prisma"));
});
afterAll(async () => {
	await disconnectPrisma();
});
beforeEach(resetDatabase);

describe("userRepository (real PostgreSQL)", () => {
	userRepositoryContract(() => world);
});

describe("what PostgreSQL adds", () => {
	const person = (o: Record<string, any> = {}) =>
		repo.create({
			firstName: "Ada",
			lastName: "Obi",
			email: `p${++n}@example.test`,
			telephone: `0805${String(n).padStart(7, "0")}`,
			bvn: `3333${n}`,
			password: "$2a$secret",
			...o,
		});

	it("the lists do not even read the hash, the code or the BVN: the records have none of them", async () => {
		await person({ privilege: "reseller", isAdmin: true, token: "CODE-123" });
		for (const record of [
			...(await repo.findByPrivilege("reseller")),
			...(await repo.findByPrivilege()),
			...(await repo.findAdminsExcept([])),
			...(await repo.withWallets()),
			...(await repo.allCustomers(undefined)),
			...(await repo.pageOfCustomers(undefined, {})).data,
		]) {
			expect(record.password).toBeUndefined();
			expect(record.token).toBeUndefined();
			expect(record.bvn).toBeUndefined();
		}
	});

	it("a person who is no id is nobody: lookups answer null, changes change nothing", async () => {
		const user = await person();
		for (const bad of ["nobody", "", {}, { $ne: "" }, 12, null, undefined]) {
			expect(await repo.findById(bad)).toBeNull();
			expect(await repo.findProfile(bad)).toBeNull();
			expect(await repo.setPassword(bad, "x")).toBeNull();
			expect(await repo.setPrivilege(bad, "agent")).toBeNull();
			expect(await repo.remove(bad)).toBeNull();
		}
		expect((await repo.findById(user._id)).privilege).toBe("user");
		expect(await db.user.count()).toBe(1);
	});

	it("a sort the list does not offer is ignored (nobody can order customers by their password hash)", async () => {
		await person();
		await person();
		for (const sort of [
			"password",
			"-token",
			"bvn",
			"constructor",
			"__proto__",
			"id; DROP TABLE users",
		]) {
			const page = await repo.pageOfCustomers(undefined, { sort, limit: 1e9 });
			expect(page.total).toBe(2);
			expect(page.data).toHaveLength(2);
		}
		expect(await db.user.count()).toBe(2);
	});

	it("a search word is plain text: % and _ are letters, and nothing in it is a pattern or a statement", async () => {
		await person({ firstName: "50%Ada" });
		await person({ firstName: "50xBob" });
		expect((await repo.pageOfCustomers("50%", {})).total).toBe(1);
		expect((await repo.pageOfCustomers("50", {})).total).toBe(2);
		expect((await repo.pageOfCustomers(".*", {})).total).toBe(0);
		expect((await repo.pageOfCustomers("' OR 1=1 --", {})).total).toBe(0);
		expect(await repo.idsMatching("50%")).toHaveLength(1);
	});

	it("fields that are not meant to be set from outside are not set: the id, the slug, the dates", async () => {
		const forced = newId();
		const made = await person({
			id: forced,
			_id: forced,
			slug: "forced",
			createdAt: new Date(0),
			nonsense: 1,
		});
		expect(made._id).not.toBe(forced);
		expect(made.slug).toBe("obi-ada");
		expect(made.createdAt.getTime()).toBeGreaterThan(1_000_000);
		expect((made as any).nonsense).toBeUndefined();
	});

	it("a reference to a picture or a wallet must be an id, and must exist", async () => {
		const user = await person();
		await expect(repo.setAvatar(user._id, "nobody")).rejects.toThrow(
			/must be an id/
		);
		await expect(repo.setAvatar(user._id, newId())).rejects.toMatchObject({
			code: "P2003",
		});
		await expect(repo.setWallet(user._id, newId())).rejects.toMatchObject({
			code: "P2003",
		});
		expect((await repo.findById(user._id)).avatar ?? null).toBeNull();
	});

	it("a date must be a date", async () => {
		const user = await person();
		await expect(person({ lastVisited: "not a date" })).rejects.toThrow(
			/must be a date/
		);
		expect(await repo.touchLastVisited(user._id)).not.toBeNull();
	});

	it("the slug of two people made at the same moment is never the same (the second waits or is refused, never doubled)", async () => {
		const made = await Promise.allSettled(
			Array.from({ length: 5 }, () => person())
		);
		const slugs = (await db.user.findMany({ select: { slug: true } })).map(
			u => u.slug
		);
		expect(new Set(slugs).size).toBe(slugs.length);
		expect(made.filter(r => r.status === "fulfilled").length).toBe(
			slugs.length
		);
	});

	it("changes made in a unit of work are undone with it, and a person made and removed in one leaves nothing", async () => {
		const user = await person();
		const { inTransaction } = await import("@/server/lib/transaction");
		await expect(
			inTransaction(async () => {
				await repo.setPassword(user._id, "$2a$changed");
				await repo.setStatus(user._id, true);
				throw new Error("undo");
			})
		).rejects.toThrow("undo");
		expect(await repo.findById(user._id)).toMatchObject({
			password: "$2a$secret",
			status: false,
		});
		await inTransaction(async () => {
			const temp = await person();
			await repo.remove(temp._id);
		});
		expect(await db.user.count()).toBe(1);
	});

	it("two codes set at the same moment: one wins, and each caller is told what it replaced", async () => {
		const user = await person({ token: "START" });
		const was = await Promise.all(
			["A", "B"].map(token => repo.setToken(user._id, token).then(r => r.token))
		);
		const now = (await repo.findById(user._id)).token;
		expect(["A", "B"]).toContain(now);
		expect(was).toContain("START");
		expect(was.sort()).toEqual(["START", now === "A" ? "B" : "A"].sort());
	});

	it("insertUser (the test helper) makes people the repository can read", async () => {
		const row = await insertUser();
		expect((await repo.findById(row.id)).email).toBe(row.email);
	});
});

describe("what a profile update can change", () => {
	it("only the person's own details: a patch that names a privilege, a password or a flag changes none of them", async () => {
		const made = await insertUser({
			privilege: "user",
			password: "hashed-original",
			isAdmin: false,
		});
		await repo.updateProfile(made.id, {
			bio: "new bio",
			firstName: "Nia",
			privilege: "agent",
			password: "attacker-chosen",
			isAdmin: true,
			status: false,
			token: "x",
		});
		const row = await db.user.findUniqueOrThrow({ where: { id: made.id } });
		expect(row).toMatchObject({
			bio: "new bio",
			firstName: "Nia",
			privilege: "user",
			password: "hashed-original",
			isAdmin: false,
			status: made.status, // as it was
		});
		expect(row.token).not.toBe("x");
	});
});
