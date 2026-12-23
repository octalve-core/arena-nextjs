import { newId } from "@/server/lib/new-id";

/**
 * A stand-in for the id object a test used to get from the MongoDB driver: it prints as an id, says it is an
 * ObjectId (`_bsontype`), and is what a request's `user._id` looked like. The application accepts an id as text, as an
 * object that prints as one, or as a record with an `_id` (src/server/repositories/ids.ts).
 */
export class ObjectId {
	readonly _bsontype = "ObjectId";
	private readonly hex: string;
	constructor(hex?: string) {
		this.hex = hex ?? newId();
	}
	toString() {
		return this.hex;
	}
	toHexString() {
		return this.hex;
	}
	toJSON() {
		return this.hex;
	}
	equals(other: unknown) {
		return String(other) === this.hex;
	}
}
