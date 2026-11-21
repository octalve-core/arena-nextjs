import { afterEach, describe, expect, it, vi } from "vitest";
import { byStore, coreStore } from "@/server/lib/data-store";

// ADR 0015, stage 3: which database holds the core records, and a repository with two implementations.
afterEach(() => {
	delete process.env.DATA_STORE_CORE;
	vi.restoreAllMocks();
});

describe("coreStore", () => {
	it("is mongo unless told otherwise", () => {
		expect(coreStore()).toBe("mongo");
		process.env.DATA_STORE_CORE = "";
		expect(coreStore()).toBe("mongo");
		process.env.DATA_STORE_CORE = " mongo ";
		expect(coreStore()).toBe("mongo");
	});
	it("is postgres when told", () => {
		process.env.DATA_STORE_CORE = "postgres";
		expect(coreStore()).toBe("postgres");
	});
	it.each(["Postgres", "postgresql", "pg", "mongodb", "1", "null"])(
		"%s is an error, not a guess",
		value => {
			process.env.DATA_STORE_CORE = value;
			expect(() => coreStore()).toThrow(/must be "mongo" or "postgres"/);
		}
	);
	it("an absurdly long value does not end up whole in the message", () => {
		process.env.DATA_STORE_CORE = "x".repeat(5000);
		expect(() => coreStore()).toThrow(
			expect.objectContaining({ message: expect.stringMatching(/^.{0,120}$/) })
		);
	});
});

describe("byStore", () => {
	const make = () => ({
		mongo: { name: () => "mongo", other: () => "m-other" },
		postgres: { name: () => "postgres", other: () => "p-other" },
	});

	it("answers from the implementation of the store in use, at the moment of each call", () => {
		const repo = byStore(make());
		expect(repo.name()).toBe("mongo");
		process.env.DATA_STORE_CORE = "postgres";
		expect(repo.name()).toBe("postgres");
		delete process.env.DATA_STORE_CORE;
		expect(repo.name()).toBe("mongo");
	});

	it("a method that calls the repository by name reaches the right side", () => {
		const impls: any = {
			mongo: { a: () => repo.b(), b: () => "mongo-b" },
			postgres: { a: () => repo.b(), b: () => "postgres-b" },
		};
		const repo: any = byStore(impls);
		process.env.DATA_STORE_CORE = "postgres";
		expect(repo.a()).toBe("postgres-b");
	});

	it("shows the methods of the implementation in use", () => {
		const repo = byStore(make());
		expect(Object.keys(repo).sort()).toEqual(["name", "other"]);
		expect("name" in repo).toBe(true);
		expect("nothing" in repo).toBe(false);
	});

	it("a test can replace a method (vi.spyOn) and every caller sees it; undoing it restores the original", () => {
		const impls = make();
		const repo = byStore(impls);
		const spy = vi.spyOn(repo, "name").mockReturnValue("replaced");
		expect(repo.name()).toBe("replaced");
		expect(impls.mongo.name()).toBe("replaced");
		expect(impls.postgres.name()).toBe("postgres"); // only the implementation in use
		spy.mockRestore();
		expect(repo.name()).toBe("mongo");
	});

	it("assigning a method replaces it in the implementation in use, and deleting it removes it", () => {
		const impls = make();
		const repo: any = byStore(impls);
		repo.name = () => "assigned";
		expect(impls.mongo.name()).toBe("assigned");
		expect(impls.postgres.name()).toBe("postgres");
		delete repo.name;
		expect("name" in impls.mongo).toBe(false);
	});

	it("an unknown store is an error on use, not a silent choice of one side", () => {
		const repo = byStore(make());
		process.env.DATA_STORE_CORE = "oops";
		expect(() => repo.name()).toThrow(/must be "mongo" or "postgres"/);
	});
});
