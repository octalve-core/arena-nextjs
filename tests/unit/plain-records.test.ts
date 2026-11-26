import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isId, newId } from "@/server/lib/new-id";
import { isValidObjectId } from "@/server/middleware/auth";
import { fieldsOf, snapshotOf } from "@/server/repositories/plain";
import { plain } from "@/server/repositories/postgres/values";
import { ObjectId } from "../support/object-id";

// ADR 0015, stage 3: code outside the repositories no longer reaches into a Mongoose document. A row read from
// PostgreSQL is a plain object, so what a document gave (`_doc`, `toObject()`, an ObjectId's own check) has to come
// from somewhere that works for both.

const doc = () =>
	plain({ name: "n", secret: "s", inner: { a: 1 } }) as Record<string, any>;

describe("fieldsOf: the stored fields, to spread into a response", () => {
	it("a record gives exactly its stored fields", () => {
		const d = { ...doc(), _id: "a".repeat(24) };
		expect({ ...fieldsOf(d) }).toEqual({
			_id: "a".repeat(24),
			name: "n",
			secret: "s",
			inner: { a: 1 },
		});
		expect(fieldsOf(d).name).toBe("n");
	});
	it("a plain row (what PostgreSQL gives) is its own fields", () => {
		const row = { _id: "a".repeat(24), name: "n" };
		expect({ ...fieldsOf(row), extra: 1 }).toEqual({ ...row, extra: 1 });
	});
	it("a missing record is `{}`, as spreading `undefined?._doc` was", () => {
		expect({ ...fieldsOf(undefined) }).toEqual({});
		expect({ ...fieldsOf(null) }).toEqual({});
		expect({ ...fieldsOf(undefined), x: 1 }).toEqual({ x: 1 });
	});
	it("is shallow: a nested document keeps its own toJSON (so a populated person's secrets stay out of a response)", () => {
		const child = plain(
			{ name: "c", password: "hash" },
			({ password: _p, ...json }) => json
		);
		const parent: any = doc();
		parent.child = child;
		const out = JSON.parse(JSON.stringify({ ...fieldsOf(parent) }));
		expect(out.child.name).toBe("c");
		expect(out.child.password).toBeUndefined();
	});
});

describe("snapshotOf: a deep plain copy, for a log", () => {
	it("a record gives what `toObject()` gave", () => {
		const d = doc();
		expect(snapshotOf(d)).toEqual(d.toObject());
		// A copy: changing it does not change the record.
		snapshotOf(d).inner.a = 99;
		expect(d.inner.a).toBe(1);
	});
	it("a plain row is copied (the original is not the thing returned)", () => {
		const row = { name: "n", secret: "s" };
		const copy = snapshotOf(row);
		expect(copy).toEqual(row);
		expect(copy).not.toBe(row);
	});
});

describe("isValidObjectId", () => {
	const oid = new ObjectId();
	/** [input, is it an id]: only a text of exactly 24 lowercase hexadecimal characters is one. */
	const inputs: [unknown, boolean][] = [
		[newId(), true],
		[String(oid), true],
		[String(oid).toUpperCase(), false],
		[String(oid).slice(0, 23), false],
		[`${oid}0`, false],
		["abcdefghijkl", false], // 12 characters: the MongoDB driver accepted it as raw bytes
		["abcdefghijk", false],
		["", false],
		[" ".repeat(24), false],
		["g".repeat(24), false],
		["0".repeat(24), true],
		["f".repeat(24), true],
		[`${String(oid).slice(0, 23)}\n`, false],
		[12, false],
		[1_700_000_000, false],
		[0, false],
		[NaN, false],
		[-1, false],
		[oid, false],
		[Buffer.from(String(oid), "hex"), false],
		[new Uint8Array(12), false],
		[{ toHexString: () => String(oid) }, false],
		[{ _id: String(oid) }, false],
		[{ $ne: "" }, false],
		[[String(oid)], false],
		[[], false],
		[{}, false],
		[true, false],
		[false, false],
		[null, false],
		[undefined, false],
		[Symbol.iterator, false],
		[() => String(oid), false],
	];
	it.each(inputs.map(([v, valid], i) => [i, v, valid] as const))(
		"input #%i is judged as it always was",
		(_i, value, valid) => {
			expect(isValidObjectId(value)).toBe(valid);
			expect(isId(value)).toBe(valid);
		}
	);
	it("accepts what newId() makes, and only 24 lowercase hex characters", () => {
		for (let i = 0; i < 50; i++) expect(isValidObjectId(newId())).toBe(true);
		expect(isValidObjectId("A".repeat(24))).toBe(false);
	});
});

describe("ratchet: nothing knows what a Mongoose document is", () => {
	const src = path.resolve(__dirname, "../../src");
	const walk = (dir: string): string[] =>
		fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory())
				return entry.name === "generated" ? [] : walk(full);
			return /\.tsx?$/.test(entry.name) ? [full] : [];
		});
	const code = (file: string) =>
		fs
			.readFileSync(file, "utf8")
			.split("\n")
			.filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line))
			.join("\n");

	it("no file imports mongoose (ADR 0015: it is gone)", () => {
		const offenders = walk(src).filter(f =>
			/from\s+["']mongoose["']|require\(["']mongoose["']\)/.test(code(f))
		);
		expect(offenders.map(f => path.relative(src, f))).toEqual([]);
	});
	it("no file outside the repositories reads `_doc` or calls `.toObject()` (use fieldsOf / snapshotOf)", () => {
		const offenders = walk(src)
			.filter(f => {
				const rel = path.relative(src, f).split(path.sep).join("/");
				return !rel.startsWith("server/repositories/");
			})
			.filter(f => /\._doc\b|\.toObject\(/.test(code(f)));
		expect(offenders.map(f => path.relative(src, f))).toEqual([]);
	});
});
