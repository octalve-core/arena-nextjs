-- Rules the Prisma schema language cannot express, written by hand. Prisma does not read or drop check constraints,
-- so these are not drift: `prisma migrate dev` and `prisma migrate diff` do not see them.

-- 1. Ids are 24 lowercase hexadecimal characters (ADR 0015, rule 3): the API's contract, and the layout of an
--    ObjectId (src/server/lib/new-id.ts). The primary key of every table has it, and so, through its foreign key, does
--    every reference. The application's own id check (isValidObjectId) already refuses upper case. `setup_locks` is
--    the one exception: its only row's id is the name `first-agent`.
ALTER TABLE "activities" ADD CONSTRAINT "activities_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "airtime_converters" ADD CONSTRAINT "airtime_converters_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "banks" ADD CONSTRAINT "banks_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "become_agents" ADD CONSTRAINT "become_agents_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "bonuses" ADD CONSTRAINT "bonuses_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "cards" ADD CONSTRAINT "cards_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "contents" ADD CONSTRAINT "contents_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "conversion_numbers" ADD CONSTRAINT "conversion_numbers_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "data_plans" ADD CONSTRAINT "data_plans_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "education_pins" ADD CONSTRAINT "education_pins_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "education_plans" ADD CONSTRAINT "education_plans_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "faqs" ADD CONSTRAINT "faqs_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "jwt_tokens" ADD CONSTRAINT "jwt_tokens_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "logins" ADD CONSTRAINT "logins_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "manual_banks" ADD CONSTRAINT "manual_banks_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "pending_histories" ADD CONSTRAINT "pending_histories_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "settings" ADD CONSTRAINT "settings_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "use_cases" ADD CONSTRAINT "use_cases_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "users" ADD CONSTRAINT "users_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "wallet_histories" ADD CONSTRAINT "wallet_histories_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');
ALTER TABLE "webhooks" ADD CONSTRAINT "webhooks_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$');

-- 2. A person must have a BVN unless they are an agent (the first agent, made by the setup wizard, has none): the
--    Mongoose `required: function () { return this.privilege !== "agent" }` of user.model.ts. (MongoDB's unique
--    index also let only ONE person go without a BVN; a unique index in PostgreSQL ignores NULLs, so that side effect
--    is not reproduced.)
ALTER TABLE "users" ADD CONSTRAINT "users_bvn_required_unless_agent"
	CHECK ("privilege" = 'agent' OR ("bvn" IS NOT NULL AND "bvn" <> ''));
