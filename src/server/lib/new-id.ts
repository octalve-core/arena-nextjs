import { randomBytes } from "node:crypto";

/**
 * A new row's id on PostgreSQL (ADR 0015, rule 3): 24 lowercase hexadecimal characters laid out as an ObjectId is, so
 * the API's contract (24-character ids, checked by the validators and the client in dozens of places) holds and so
 * does `mongoose.isValidObjectId` while both databases are in use. The tables have no default for `id`: the
 * application makes it, here.
 *
 *   4 bytes  seconds since the epoch, big-endian   ids made later sort later (to the second)
 *   5 bytes  random, chosen once per process       two processes never share a counter sequence
 *   3 bytes  counter, started at a random value    ids made in the same second by one process are all different
 *
 * That is the layout MongoDB drivers use (the random part is per process, not per machine, which is all that is
 * needed). The counter wraps after 16,777,216 ids, far more than one process makes in a second.
 */
export const ID_PATTERN = /^[0-9a-f]{24}$/;

/**
 * Is this value an id: a string of 24 lowercase hexadecimal characters? (Anything else, an upper-case spelling, a
 * 12-character string, an object, a number, is not: the old check built an ObjectId from it and compared its text.)
 */
export const isId = (value: unknown): value is string =>
	typeof value === "string" && ID_PATTERN.test(value);

const processRandom = randomBytes(5);
let counter = randomBytes(3).readUIntBE(0, 3);

/** @param now milliseconds since the epoch; only a test passes it */
export function newId(now: number = Date.now()): string {
	const id = Buffer.allocUnsafe(12);
	id.writeUInt32BE(Math.floor(now / 1000) >>> 0, 0);
	processRandom.copy(id, 4);
	counter = (counter + 1) & 0xffffff;
	id.writeUIntBE(counter, 9, 3);
	return id.toString("hex");
}
