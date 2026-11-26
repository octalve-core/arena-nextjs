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
	"airtime-converter": () => import("@/server/models/airtime-converter.model"),
	apikey: () => import("@/server/models/apikey.model"),
	bank: () => import("@/server/models/bank.model"),
	"become-agent": () => import("@/server/models/become-agent.model"),
	bonus: () => import("@/server/models/bonus.model"),
	card: () => import("@/server/models/card.model"),
	contact: () => import("@/server/models/contact.model"),
	content: () => import("@/server/models/content.model"),
	"conversion-number": () => import("@/server/models/conversion-number.model"),
	"data-plan": () => import("@/server/models/data-plan.model"),
	"education-pin": () => import("@/server/models/education-pin.model"),
	"education-plan": () => import("@/server/models/education-plan.model"),
	faq: () => import("@/server/models/faq.model"),
	"idempotency-key": () => import("@/server/models/idempotency-key.model"),
	"jwt-token": () => import("@/server/models/jwt-token.model"),
	login: () => import("@/server/models/login.model"),
	"manual-account": () => import("@/server/models/manual-account.model"),
	notification: () => import("@/server/models/notification.model"),
	"pending-history": () => import("@/server/models/pending-history.model"),
	referral: () => import("@/server/models/referral.model"),
	settings: () => import("@/server/models/settings.model"),
	"setup-lock": () => import("@/server/models/setup-lock.model"),
	transaction: () => import("@/server/models/transaction.model"),
	"use-case": () => import("@/server/models/use-case.model"),
	user: () => import("@/server/models/user.model"),
	"wallet-history": () => import("@/server/models/wallet-history.model"),
	wallet: () => import("@/server/models/wallet.model"),
	webhook: () => import("@/server/models/webhook.model"),
} as const;

export type DataModelName = keyof typeof loaders;

/** The model of a table by the name of its file in `src/server/models` (without `.model.ts`). */
export const dataModel = async (name: DataModelName): Promise<any> => {
	// With the core on PostgreSQL (DATA_STORE_CORE=postgres) the 15 core models are the tables, behind the same calls.
	if (process.env.DATA_STORE_CORE?.trim() === "postgres") {
		const { CORE_MODELS, postgresModel } = await import("./postgres-models");
		if (CORE_MODELS.includes(name)) return postgresModel(name);
	}
	return (await loaders[name]()).default;
};
