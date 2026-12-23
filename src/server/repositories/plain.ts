/**
 * What a stored record looks like as plain data (ADR 0015, stage 3).
 *
 * Code outside the repositories used to reach into a Mongoose document (`record._doc`, `record.toObject()`) to get
 * "the record's fields" for a response or a log. A row read from PostgreSQL is already a plain object and has neither,
 * so `{ ...row._doc }` would spread nothing, and say nothing about it. These two functions are the only place that
 * knows the difference: callers ask for the fields, and what a repository returned (a document today, a plain row
 * tomorrow) gives them.
 */

/**
 * The stored fields of a record as a plain object, to spread into a response: `{ ...fieldsOf(wallet), pin: true }`.
 * Shallow: a populated reference stays what it was (a record keeps its own `toJSON`, so the password and the codes
 * of a populated person are still left out of a response). A missing record gives `{}`.
 */
export const fieldsOf = (record: any): Record<string, any> => record ?? {};

/**
 * A deep, plain copy of a record, for keeping in a log or comparing: changing the copy never changes the record.
 */
export const snapshotOf = (record: any): Record<string, any> => {
	const own =
		typeof record?.toObject === "function" ? record.toObject() : { ...record };
	try {
		return structuredClone(own);
	} catch {
		return own; // something that cannot be cloned (a function): the shallow copy is what there is
	}
};
