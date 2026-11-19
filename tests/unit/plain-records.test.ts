import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { isId, newId } from "@/server/lib/new-id";
import { isValidObjectId } from "@/server/middleware/auth";
import { fieldsOf, snapshotOf } from "@/server/repositories/plain";

// ADR 0015, stage 3: code outside the repositories no longer reaches into a Mongoose document. A row read from
// PostgreSQL is a plain object, so what a document gave (`_doc`, `toObject()`, an ObjectId's own check) has to come
// from somewhere that works for both.

const Thing = mongoose.model(
	"PlainRecordsThing",
	new mongoose.Schema({
		name: String,
		secret: String,
		inner: { a: Number },
	})
);
const doc = () =>
	new Thing({ name: "n", secret: "s", inner: { a: 1 } }) as unknown as Record<
		string,
		any
	>;

describe("fieldsOf: the stored fields, to spread into a response", () => {
	it("a document gives exactly what `{ ...doc._doc }` gave", () => {
		const d = doc();
		expect({ ...fieldsOf(d) }).toEqual({ ...d._doc });
		expect(fieldsOf(d).name).toBe("n");
		expect(String(fieldsOf(d)._id)).toBe(String(d._id));
	});
	it("a plain row (what PostgreSQL gives) is its own fields", () => {
		const row = { _id: "a".repeat(24), name: "n" };
		expect({ ...fieldsOf(row), extra: 1 }).toEqual({ ...row, extra: 1 });
	});
	it("a missing record is `{}`, as spreading `undefined?._doc` was", () => {
		expect({ ...fieldsOf(undefined) }).toEqual({});
		expect({ ...fieldsOf(null) }).toEqual({});
		expect({ ...undefined, ...fieldsOf(undefined), x: 1 }).toEqual({ x: 1 });
	});
	it("is shallow: a nested document keeps its own toJSON (so a populated person's secrets stay out of a response)", () => {
		const Child = mongoose.model(
			"PlainRecordsChild",
			new mongoose.Schema(
				{ name: String, password: String },
				{
					toJSON: {
						transform: (_d: any, ret: any) => {
							delete ret.password;
							return ret;
						},
					},
				}
			)
		);
		const child = new Child({ name: "c", password: "hash" });
		const parent: any = doc();
		parent._doc.child = child;
		const out = JSON.parse(JSON.stringify({ ...fieldsOf(parent) }));
		expect(out.child.name).toBe("c");
		expect(out.child.password).toBeUndefined();
	});
});

describe("snapshotOf: a deep plain copy, for a log", () => {
	it("a document gives what `toObject()` gave", () => {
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

describe("isValidObjectId without Mongoose", () => {
	/** The check the controllers used before: an ObjectId built from the value, compared by its text. */
	const before = (id: any) => {
		const { ObjectId } = mongoose.Types;
		if (ObjectId.isValid(id)) {
			if (String(new ObjectId(id)) === id) return true;
			return false;
		}
		return false;
	};
	const oid = new mongoose.Types.ObjectId();
	const inputs: unknown[] = [
		newId(),
		String(oid),
		String(oid).toUpperCase(),
		String(oid).slice(0, 23),
		`${oid}0`,
		"abcdefghijkl", // 12 characters: Mongoose accepts it as raw bytes
		"abcdefghijk",
		"",
		" ".repeat(24),
		"g".repeat(24),
		"0".repeat(24),
		"f".repeat(24),
		`${String(oid).slice(0, 23)}\n`,
		12,
		1_700_000_000,
		0,
		NaN,
		-1,
		oid,
		Buffer.from(String(oid), "hex"),
		new Uint8Array(12),
		{ toHexString: () => String(oid) },
		{ _id: String(oid) },
		{ $ne: "" },
		[String(oid)],
		[],
		{},
		true,
		false,
		null,
		undefined,
		Symbol.iterator,
		() => String(oid),
	];
	it.each(inputs.map((v, i) => [i, v] as const))(
		"agrees with the ObjectId-based check for input #%i",
		(_i, value) => {
			let expected: boolean;
			try {
				expected = before(value);
			} catch {
				// The old check threw on a Symbol (String(Symbol) throws on conversion in some paths): never valid.
				expected = false;
			}
			expect(isValidObjectId(value)).toBe(expected);
			expect(isId(value)).toBe(expected);
		}
	);
	it("accepts what newId() makes, and only 24 lowercase hex characters", () => {
		for (let i = 0; i < 50; i++) expect(isValidObjectId(newId())).toBe(true);
		expect(isValidObjectId("A".repeat(24))).toBe(false);
	});
});

describe("ratchet: nothing outside the data layer knows what a Mongoose document is", () => {
	const src = path.resolve(__dirname, "../../src");
	const walk = (dir: string): string[] =>
		fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory())
				return entry.name === "generated" ? [] : walk(full);
			return /\.tsx?$/.test(entry.name) ? [full] : [];
		});
	/** Where Mongoose may still be imported until the last stage deletes it. */
	const allowed = (file: string) => {
		const rel = path.relative(src, file).split(path.sep).join("/");
		return (
			rel.startsWith("server/models/") ||
			rel.startsWith("server/repositories/") ||
			rel === "server/lib/db.ts" ||
			rel === "server/lib/transaction.ts"
		);
	};
	const code = (file: string) =>
		fs
			.readFileSync(file, "utf8")
			.split("\n")
			.filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line))
			.join("\n");
	const outside = walk(src).filter(f => !allowed(f));

	it("no file outside models, repositories and the connection helpers imports mongoose", () => {
		const offenders = outside.filter(f =>
			/from\s+["']mongoose["']|require\(["']mongoose["']\)/.test(code(f))
		);
		expect(offenders.map(f => path.relative(src, f))).toEqual([]);
	});
	it("no file outside the repositories reads `_doc` or calls `.toObject()` (use fieldsOf / snapshotOf)", () => {
		const offenders = walk(src)
			.filter(f => {
				const rel = path.relative(src, f).split(path.sep).join("/");
				return (
					!rel.startsWith("server/repositories/") &&
					!rel.startsWith("server/models/")
				);
			})
			.filter(f => /\._doc\b|\.toObject\(/.test(code(f)));
		expect(offenders.map(f => path.relative(src, f))).toEqual([]);
	});
});
