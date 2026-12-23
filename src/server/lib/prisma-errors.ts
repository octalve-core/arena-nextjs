/**
 * What a database error may say to the rest of the application (ADR 0015, stage 3.4).
 *
 * Prisma's error messages are written for a developer's terminal: they quote the SOURCE FILE and the lines of code
 * around the call, and for a rejected write they print the data that was being written (a password hash, a PIN) and
 * the constraint's name. The controllers answer with `error.message` in 357 places, as they did with Mongoose, whose
 * messages were short and safe. So the message is replaced where the error is born, by one of the plain sentences
 * below, and nothing of the request, the source or the data survives in it.
 *
 * `name`, `code` and `meta` are untouched (the code decides retries, duplicate keys and "no such row"), and `meta`
 * carries the database's own wording, never the values written.
 */
const REQUIRED = /Argument `([A-Za-z0-9_]+)` is missing/g;

type PrismaLike = { name?: string; code?: string; message: string };

const sentenceFor = (error: PrismaLike): string => {
	switch (error.name) {
		case "PrismaClientValidationError": {
			const missing = [...error.message.matchAll(REQUIRED)].map(m => m[1]);
			return missing.length
				? `${missing.join(", ")} ${missing.length > 1 ? "are" : "is"} required`
				: "The record is not valid";
		}
		case "PrismaClientKnownRequestError":
			switch (error.code) {
				case "P2002":
					return "That value is already in use";
				case "P2003":
					return "The change conflicts with a record this one is tied to";
				case "P2025":
					return "The record was not found";
				case "P2034":
					return "The change conflicted with another one; try again";
				default:
					return "The database could not complete the request";
			}
		case "PrismaClientInitializationError":
			return "The database is unavailable";
		default:
			return "The database could not complete the request";
	}
};

/** True for the errors Prisma raises (and only those). */
export const isPrismaError = (error: unknown): error is PrismaLike =>
	typeof error === "object" &&
	error !== null &&
	typeof (error as PrismaLike).name === "string" &&
	(error as PrismaLike).name.startsWith("PrismaClient");

/** The error with a message that is safe to show. Any other error is returned as it is. */
export const cleanPrismaError = <T>(error: T): T => {
	if (!isPrismaError(error)) return error;
	const sentence = sentenceFor(error);
	error.message = sentence;
	// The stack was captured with the original message in its first lines; keep the frames, not the text.
	if (typeof (error as any).stack === "string")
		(error as any).stack = `${error.name}: ${sentence}\n${(error as any).stack
			.split("\n")
			.filter((line: string) => /^\s+at /.test(line))
			.join("\n")}`;
	return error;
};
