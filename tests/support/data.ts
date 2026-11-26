/**
 * The one door from a test to a stored record (ADR 0015, stage 3).
 *
 * A test that seeds or checks the database used to import a Mongoose model itself, which ties it to MongoDB. It asks
 * for the model here instead, by the name of its file (`dataModel("user")`). Today this hands back the Mongoose
 * model; when a model moves to PostgreSQL this is the one place that changes, and the test files run unchanged
 * against the new database. A ratchet test (tests/unit/test-data-boundary.test.ts) keeps the tests from importing
 * a model any other way.
 *
 * It imports lazily, as the tests did: a test sets its environment (the database address) before the first import.
 */
const loaders = {
	activity: () => import("@/server/models/activity.model"),
	apikey: () => import("@/server/models/apikey.model"),
	bank: () => import("@/server/models/bank.model"),
	card: () => import("@/server/models/card.model"),
	contact: () => import("@/server/models/contact.model"),
	"data-plan": () => import("@/server/models/data-plan.model"),
	faq: () => import("@/server/models/faq.model"),
	"idempotency-key": () => import("@/server/models/idempotency-key.model"),
	"jwt-token": () => import("@/server/models/jwt-token.model"),
	login: () => import("@/server/models/login.model"),
	"manual-account": () => import("@/server/models/manual-account.model"),
	settings: () => import("@/server/models/settings.model"),
	"setup-lock": () => import("@/server/models/setup-lock.model"),
	"use-case": () => import("@/server/models/use-case.model"),
} as const;

export type DataModelName =
	| keyof typeof loaders
	| "user"
	| "wallet"
	| "wallet-history"
	| "transaction"
	| "pending-history"
	| "notification"
	| "airtime-converter"
	| "conversion-number"
	| "become-agent"
	| "referral"
	| "bonus"
	| "education-pin"
	| "education-plan"
	| "content"
	| "webhook";

/** The model of a table by the name of its file in `src/server/models` (without `.model.ts`). */
export const dataModel = async (name: DataModelName): Promise<any> => {
	// The 15 core models are PostgreSQL tables behind the same calls; the rest are still Mongoose models.
	const { CORE_MODELS, postgresModel } = await import("./postgres-models");
	return CORE_MODELS.includes(name)
		? postgresModel(name)
		: (await loaders[name as keyof typeof loaders]()).default;
};
