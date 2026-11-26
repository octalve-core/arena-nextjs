/**
 * The one door from a test to a stored record (ADR 0015, stage 3).
 *
 * A test that seeds or checks the database asks for the model here, by the name its Mongoose file had
 * (`dataModel("user")`), and gets the Mongoose-shaped door over the PostgreSQL table (tests/support/postgres-models.ts).
 * A ratchet test (tests/unit/test-data-boundary.test.ts) keeps the tests from reaching a table any other way.
 *
 * It imports lazily, as the tests did: a test sets its environment (the database address) before the first import.
 */
import type { ModelName } from "./postgres-models";

export type DataModelName = ModelName;

/** The model of a table by the name its file had in `src/server/models` (without `.model.ts`). */
export const dataModel = async (name: DataModelName): Promise<any> => {
	const { postgresModel } = await import("./postgres-models");
	return postgresModel(name);
};
