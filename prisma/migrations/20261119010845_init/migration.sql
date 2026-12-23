-- CreateEnum
CREATE TYPE "idempotency_status" AS ENUM ('in_progress', 'completed', 'failed');

-- CreateTable
CREATE TABLE "users" (
    "id" VARCHAR(24) NOT NULL,
    "slug" TEXT,
    "referral_code" TEXT NOT NULL DEFAULT '',
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "telephone" TEXT NOT NULL,
    "bvn" TEXT,
    "password" TEXT NOT NULL,
    "is_email_verified" BOOLEAN NOT NULL DEFAULT false,
    "is_to_reset" BOOLEAN NOT NULL DEFAULT false,
    "last_visited" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "token" TEXT NOT NULL DEFAULT '',
    "avatar_id" VARCHAR(24),
    "wallet_id" VARCHAR(24),
    "privilege" TEXT NOT NULL DEFAULT 'user',
    "gender" TEXT NOT NULL DEFAULT '',
    "organisation_id" VARCHAR(24),
    "is_admin" BOOLEAN NOT NULL DEFAULT false,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "bio" TEXT NOT NULL DEFAULT '',
    "case" TEXT NOT NULL DEFAULT 'otp',
    "status_text" TEXT NOT NULL DEFAULT 'pending',
    "status" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallets" (
    "id" VARCHAR(24) NOT NULL,
    "slug" TEXT,
    "wallet_id" TEXT NOT NULL,
    "external_cebiz" TEXT NOT NULL DEFAULT '',
    "user_id" VARCHAR(24),
    "bonus" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "referral" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "commission" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "available" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "test_bonus" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "test_referral" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "test_commission" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "test_available" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status_text" TEXT NOT NULL DEFAULT 'active',
    "status" BOOLEAN NOT NULL DEFAULT true,
    "wallet_pin" TEXT NOT NULL DEFAULT '',
    "monnify_account" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "logins" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24),
    "user_path" TEXT NOT NULL DEFAULT 'User',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "status_text" TEXT NOT NULL DEFAULT 'active',
    "status" BOOLEAN NOT NULL DEFAULT true,
    "duration" TIMESTAMPTZ(3),
    "no_of_suspension" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "logins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jwt_tokens" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24) NOT NULL,
    "token" TEXT NOT NULL,
    "domain" TEXT NOT NULL DEFAULT 'live',
    "channel" TEXT NOT NULL DEFAULT 'auth',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jwt_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24) NOT NULL,
    "test_key" TEXT NOT NULL,
    "live_key" TEXT NOT NULL,
    "webhook" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "become_agents" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24) NOT NULL,
    "business_name" TEXT NOT NULL,
    "state_of_residence" TEXT NOT NULL,
    "nin_number" TEXT,
    "date_of_birth" TEXT,
    "privilege" TEXT NOT NULL,
    "reason" TEXT,
    "website_url" TEXT,
    "status" BOOLEAN NOT NULL DEFAULT false,
    "status_text" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "become_agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referrals" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24),
    "referee_id" VARCHAR(24),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24),
    "item_id" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "provider" TEXT NOT NULL DEFAULT '',
    "transaction_type" TEXT NOT NULL DEFAULT '',
    "device_properties" JSONB,
    "type" TEXT NOT NULL DEFAULT 'transaction',
    "reference" TEXT NOT NULL,
    "status_text" TEXT NOT NULL DEFAULT 'pending',
    "status" BOOLEAN NOT NULL DEFAULT true,
    "charged" BOOLEAN,
    "properties" JSONB,
    "amount" DECIMAL(14,2) NOT NULL,
    "domain" TEXT NOT NULL DEFAULT 'live',
    "channel" TEXT NOT NULL DEFAULT 'auth',
    "profit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "prev_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "case" TEXT NOT NULL DEFAULT 'auto',
    "code" INTEGER NOT NULL DEFAULT 200,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_histories" (
    "id" VARCHAR(24) NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'debit',
    "prev_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "data" JSONB,
    "device_properties" JSONB,
    "item_id" TEXT NOT NULL DEFAULT '',
    "transaction_id" VARCHAR(24),
    "trans_path" TEXT NOT NULL DEFAULT 'Transaction',
    "user_id" VARCHAR(24),
    "usage" TEXT NOT NULL DEFAULT 'wallet',
    "description" TEXT NOT NULL DEFAULT 'fund',
    "title" TEXT NOT NULL DEFAULT 'wallet',
    "case" TEXT NOT NULL DEFAULT 'auto',
    "domain" TEXT NOT NULL DEFAULT 'live',
    "channel" TEXT NOT NULL DEFAULT 'auth',
    "status" BOOLEAN NOT NULL DEFAULT true,
    "status_text" TEXT NOT NULL DEFAULT 'funded',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pending_histories" (
    "id" VARCHAR(24) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "data" JSONB NOT NULL,
    "user_id" VARCHAR(24),
    "status" BOOLEAN NOT NULL DEFAULT false,
    "status_text" TEXT NOT NULL DEFAULT 'pending',
    "domain" TEXT NOT NULL DEFAULT 'live',
    "type" TEXT NOT NULL DEFAULT 'virtual',
    "provider" TEXT NOT NULL DEFAULT 'paystack',
    "action" TEXT NOT NULL DEFAULT 'approved',
    "wallet_id" VARCHAR(24),
    "wallet2_id" VARCHAR(24),
    "funding_key" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pending_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonuses" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24),
    "recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "title" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "domain" TEXT NOT NULL DEFAULT 'live',
    "channel" TEXT NOT NULL DEFAULT 'auth',
    "category" TEXT NOT NULL DEFAULT 'all',
    "device_properties" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bonuses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "airtime_converters" (
    "id" VARCHAR(24) NOT NULL,
    "reference" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "bank_name" TEXT,
    "account_number" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "return_amount" DECIMAL(14,2) NOT NULL,
    "account_name" TEXT,
    "status_text" TEXT NOT NULL DEFAULT 'pending',
    "status" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL DEFAULT '',
    "number_sent_to" TEXT NOT NULL DEFAULT '',
    "credit_mode" TEXT NOT NULL DEFAULT 'bank',
    "user_id" VARCHAR(24),
    "domain" TEXT NOT NULL DEFAULT 'live',
    "channel" TEXT NOT NULL DEFAULT 'auth',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "airtime_converters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhooks" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24),
    "transaction_id" VARCHAR(24),
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "response" JSONB,
    "code" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhooks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24) NOT NULL,
    "key" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "status" "idempotency_status" NOT NULL DEFAULT 'in_progress',
    "response_status" INTEGER,
    "response_body" JSONB,
    "last_run_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL DEFAULT (now() + '2 days'::interval),

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24),
    "recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "message" TEXT NOT NULL,
    "ref_id" TEXT NOT NULL DEFAULT '',
    "is_read" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_delivered_to" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_notified_to" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "priority" BOOLEAN NOT NULL DEFAULT false,
    "type" TEXT NOT NULL DEFAULT 'notification',
    "title" TEXT NOT NULL DEFAULT 'notification',
    "domain" TEXT NOT NULL DEFAULT 'live',
    "channel" TEXT NOT NULL DEFAULT 'auth',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activities" (
    "id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24),
    "message" TEXT NOT NULL,
    "domain" TEXT NOT NULL DEFAULT 'live',
    "reference_id" VARCHAR(24),
    "id_path" TEXT NOT NULL DEFAULT 'DataPlan',
    "title" TEXT NOT NULL DEFAULT '',
    "device_properties" JSONB,
    "data" JSONB,
    "is_admin" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_plans" (
    "id" VARCHAR(24) NOT NULL,
    "plan_id" TEXT NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "reseller_price" DECIMAL(14,2),
    "topuser_price" DECIMAL(14,2),
    "network" TEXT NOT NULL,
    "domain" TEXT NOT NULL DEFAULT 'live',
    "enabler" TEXT NOT NULL DEFAULT 'enable',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "data_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "education_plans" (
    "id" VARCHAR(24) NOT NULL,
    "type" TEXT NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "reseller_price" DECIMAL(14,2),
    "topuser_price" DECIMAL(14,2),
    "domain" TEXT NOT NULL DEFAULT 'live',
    "enabler" TEXT NOT NULL DEFAULT 'enable',
    "image_id" VARCHAR(24),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "education_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "education_pins" (
    "id" VARCHAR(24) NOT NULL,
    "type_id" VARCHAR(24),
    "bought_by_id" VARCHAR(24),
    "pin" TEXT NOT NULL,
    "domain" TEXT NOT NULL DEFAULT 'live',
    "is_bought" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "education_pins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversion_numbers" (
    "id" VARCHAR(24) NOT NULL,
    "telephone" TEXT NOT NULL,
    "percentage" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "user_id" VARCHAR(24),
    "domain" TEXT NOT NULL DEFAULT 'live',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversion_numbers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "id" VARCHAR(24) NOT NULL,
    "minimum_deposit" DECIMAL(14,2) NOT NULL DEFAULT 3000,
    "mtn_commission" DECIMAL(7,4) NOT NULL DEFAULT 2,
    "glo_commission" DECIMAL(7,4) NOT NULL DEFAULT 3,
    "airtel_commission" DECIMAL(7,4) NOT NULL DEFAULT 2,
    "mobile9_commission" DECIMAL(7,4) NOT NULL DEFAULT 3,
    "mtn_card_commission" DECIMAL(7,4) NOT NULL DEFAULT 2,
    "glo_card_commission" DECIMAL(7,4) NOT NULL DEFAULT 3,
    "airtel_card_commission" DECIMAL(7,4) NOT NULL DEFAULT 2,
    "mobile9_card_commission" DECIMAL(7,4) NOT NULL DEFAULT 3,
    "cables_commission" DECIMAL(7,4) NOT NULL DEFAULT 0.5,
    "electricity_commission" DECIMAL(7,4) NOT NULL DEFAULT 0.5,
    "education_commission" DECIMAL(7,4) NOT NULL DEFAULT 1,
    "airtime_to_cash_commission" DECIMAL(7,4) NOT NULL DEFAULT 80,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "use_cases" (
    "id" VARCHAR(24) NOT NULL,
    "registration" TEXT NOT NULL DEFAULT 'enable',
    "otp_registration" TEXT NOT NULL DEFAULT 'enable',
    "transfer_fund" TEXT NOT NULL DEFAULT 'enable',
    "auto_fund" TEXT NOT NULL DEFAULT 'enable',
    "fund_wallet" TEXT NOT NULL DEFAULT 'enable',
    "fund_wallet_paystack" TEXT NOT NULL DEFAULT 'enable',
    "fund_wallet_flutterwave" TEXT NOT NULL DEFAULT 'disable',
    "fund_wallet_monnify" TEXT NOT NULL DEFAULT 'enable',
    "fund_wallet_monnify_card" TEXT NOT NULL DEFAULT 'enable',
    "fund_wallet_cebiz" TEXT NOT NULL DEFAULT 'enable',
    "airtime" TEXT NOT NULL DEFAULT 'enable',
    "electricity" TEXT NOT NULL DEFAULT 'enable',
    "education" TEXT NOT NULL DEFAULT 'enable',
    "cables" TEXT NOT NULL DEFAULT 'enable',
    "data" TEXT NOT NULL DEFAULT 'enable',
    "airtime_mini" DECIMAL(14,2) NOT NULL DEFAULT 100,
    "airtime_max" DECIMAL(14,2) NOT NULL DEFAULT 5000,
    "airtime_to_cash" TEXT NOT NULL DEFAULT 'enable',
    "airtime_to_cash_mini" DECIMAL(14,2) NOT NULL DEFAULT 100,
    "airtime_to_cash_max" DECIMAL(14,2) NOT NULL DEFAULT 5000,
    "card_funding_mini" DECIMAL(14,2) NOT NULL DEFAULT 100,
    "card_funding_max" DECIMAL(14,2) NOT NULL DEFAULT 5000,
    "reseller_upgrade" TEXT NOT NULL DEFAULT 'enable',
    "reseller_upgrade_fee" DECIMAL(14,2) NOT NULL DEFAULT 1000,
    "topuser_upgrade" TEXT NOT NULL DEFAULT 'enable',
    "topuser_upgrade_fee" DECIMAL(14,2) NOT NULL DEFAULT 1000,
    "mtn_sme" TEXT NOT NULL DEFAULT 'enable',
    "mtn_sme2" TEXT NOT NULL DEFAULT 'enable',
    "mtn_dg" TEXT NOT NULL DEFAULT 'enable',
    "mtn_cg" TEXT NOT NULL DEFAULT 'enable',
    "airtel_dg" TEXT NOT NULL DEFAULT 'enable',
    "airtel_cg" TEXT NOT NULL DEFAULT 'enable',
    "airtel_sme" TEXT NOT NULL DEFAULT 'enable',
    "glo_normal" TEXT NOT NULL DEFAULT 'enable',
    "glo_cg" TEXT NOT NULL DEFAULT 'enable',
    "glo_dg" TEXT NOT NULL DEFAULT 'enable',
    "glo_sme" TEXT NOT NULL DEFAULT 'enable',
    "mobile9_normal" TEXT NOT NULL DEFAULT 'enable',
    "mobile9_cg" TEXT NOT NULL DEFAULT 'enable',
    "mobile9_dg" TEXT NOT NULL DEFAULT 'enable',
    "mobile9_sme" TEXT NOT NULL DEFAULT 'enable',
    "referral_bonus" TEXT NOT NULL DEFAULT 'enable',
    "referral_bonus_type" TEXT NOT NULL DEFAULT 'wallet',
    "referral_bonus_fixed" TEXT NOT NULL DEFAULT 'fixed',
    "referral_bonus_value" DECIMAL(14,2) NOT NULL DEFAULT 1,
    "referral_bonus_limit" INTEGER NOT NULL DEFAULT 1,
    "referral_commission" DECIMAL(7,4) NOT NULL DEFAULT 10,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "use_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "banks" (
    "id" VARCHAR(24) NOT NULL,
    "slug" TEXT,
    "account_number" TEXT NOT NULL,
    "account_name" TEXT NOT NULL,
    "bank_name" TEXT NOT NULL,
    "bank_code" TEXT NOT NULL,
    "user_id" VARCHAR(24),
    "domain" TEXT NOT NULL DEFAULT 'live',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "banks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manual_banks" (
    "id" VARCHAR(24) NOT NULL,
    "slug" TEXT,
    "account_number" TEXT NOT NULL,
    "account_name" TEXT NOT NULL,
    "bank_name" TEXT NOT NULL,
    "bank_code" TEXT NOT NULL,
    "user_id" VARCHAR(24),
    "domain" TEXT NOT NULL DEFAULT 'live',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "manual_banks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cards" (
    "id" VARCHAR(24) NOT NULL,
    "slug" TEXT,
    "card_number" TEXT NOT NULL,
    "card_expiry" TEXT NOT NULL,
    "card_cvv" TEXT NOT NULL,
    "user_id" VARCHAR(24),
    "brand" TEXT NOT NULL DEFAULT 'Mastercard',
    "bank" TEXT NOT NULL DEFAULT '',
    "domain" TEXT NOT NULL DEFAULT 'live',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contents" (
    "id" VARCHAR(24) NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "type" TEXT NOT NULL DEFAULT 'image',
    "url" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'jpg',
    "user_id" VARCHAR(24),
    "reference" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contacts" (
    "id" VARCHAR(24) NOT NULL,
    "slug" TEXT,
    "fullname" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "faqs" (
    "id" VARCHAR(24) NOT NULL,
    "details" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "faqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "setup_locks" (
    "id" VARCHAR(24) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "setup_locks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_slug_key" ON "users"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_telephone_key" ON "users"("telephone");

-- CreateIndex
CREATE UNIQUE INDEX "users_bvn_key" ON "users"("bvn");

-- CreateIndex
CREATE INDEX "users_avatar_id_idx" ON "users"("avatar_id");

-- CreateIndex
CREATE INDEX "users_wallet_id_idx" ON "users"("wallet_id");

-- CreateIndex
CREATE INDEX "users_organisation_id_idx" ON "users"("organisation_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_slug_key" ON "wallets"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_wallet_id_key" ON "wallets"("wallet_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_user_id_key" ON "wallets"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "logins_user_id_key" ON "logins"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "jwt_tokens_user_id_channel_key" ON "jwt_tokens"("user_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_user_id_key" ON "api_keys"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_test_key_key" ON "api_keys"("test_key");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_live_key_key" ON "api_keys"("live_key");

-- CreateIndex
CREATE INDEX "become_agents_user_id_idx" ON "become_agents"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_user_id_key" ON "referrals"("user_id");

-- CreateIndex
CREATE INDEX "referrals_referee_id_idx" ON "referrals"("referee_id");

-- CreateIndex
CREATE INDEX "transactions_user_id_created_at_idx" ON "transactions"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "transactions_reference_idx" ON "transactions"("reference");

-- CreateIndex
CREATE INDEX "transactions_item_id_idx" ON "transactions"("item_id");

-- CreateIndex
CREATE INDEX "wallet_histories_user_id_created_at_idx" ON "wallet_histories"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "wallet_histories_transaction_id_idx" ON "wallet_histories"("transaction_id");

-- CreateIndex
CREATE INDEX "wallet_histories_item_id_idx" ON "wallet_histories"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "pending_histories_funding_key_key" ON "pending_histories"("funding_key");

-- CreateIndex
CREATE INDEX "pending_histories_user_id_created_at_idx" ON "pending_histories"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "pending_histories_wallet_id_idx" ON "pending_histories"("wallet_id");

-- CreateIndex
CREATE INDEX "pending_histories_wallet2_id_idx" ON "pending_histories"("wallet2_id");

-- CreateIndex
CREATE INDEX "bonuses_user_id_idx" ON "bonuses"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "airtime_converters_item_id_key" ON "airtime_converters"("item_id");

-- CreateIndex
CREATE INDEX "airtime_converters_user_id_idx" ON "airtime_converters"("user_id");

-- CreateIndex
CREATE INDEX "webhooks_user_id_transaction_id_idx" ON "webhooks"("user_id", "transaction_id");

-- CreateIndex
CREATE INDEX "webhooks_transaction_id_idx" ON "webhooks"("transaction_id");

-- CreateIndex
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_keys_user_id_key_scope_key" ON "idempotency_keys"("user_id", "key", "scope");

-- CreateIndex
CREATE INDEX "notifications_user_id_idx" ON "notifications"("user_id");

-- CreateIndex
CREATE INDEX "notifications_recipients_idx" ON "notifications" USING GIN ("recipients");

-- CreateIndex
CREATE INDEX "activities_user_id_created_at_idx" ON "activities"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "activities_reference_id_idx" ON "activities"("reference_id");

-- CreateIndex
CREATE INDEX "education_plans_image_id_idx" ON "education_plans"("image_id");

-- CreateIndex
CREATE INDEX "education_pins_type_id_is_bought_idx" ON "education_pins"("type_id", "is_bought");

-- CreateIndex
CREATE INDEX "education_pins_bought_by_id_idx" ON "education_pins"("bought_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "conversion_numbers_network_key" ON "conversion_numbers"("network");

-- CreateIndex
CREATE INDEX "conversion_numbers_user_id_idx" ON "conversion_numbers"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "banks_slug_key" ON "banks"("slug");

-- CreateIndex
CREATE INDEX "banks_user_id_idx" ON "banks"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "manual_banks_slug_key" ON "manual_banks"("slug");

-- CreateIndex
CREATE INDEX "manual_banks_user_id_idx" ON "manual_banks"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "cards_slug_key" ON "cards"("slug");

-- CreateIndex
CREATE INDEX "cards_user_id_idx" ON "cards"("user_id");

-- CreateIndex
CREATE INDEX "contents_user_id_idx" ON "contents"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_slug_key" ON "contacts"("slug");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_avatar_id_fkey" FOREIGN KEY ("avatar_id") REFERENCES "contents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logins" ADD CONSTRAINT "logins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jwt_tokens" ADD CONSTRAINT "jwt_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "become_agents" ADD CONSTRAINT "become_agents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referee_id_fkey" FOREIGN KEY ("referee_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_histories" ADD CONSTRAINT "wallet_histories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_histories" ADD CONSTRAINT "pending_histories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_histories" ADD CONSTRAINT "pending_histories_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallet_histories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_histories" ADD CONSTRAINT "pending_histories_wallet2_id_fkey" FOREIGN KEY ("wallet2_id") REFERENCES "wallet_histories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonuses" ADD CONSTRAINT "bonuses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "airtime_converters" ADD CONSTRAINT "airtime_converters_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhooks" ADD CONSTRAINT "webhooks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhooks" ADD CONSTRAINT "webhooks_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "education_plans" ADD CONSTRAINT "education_plans_image_id_fkey" FOREIGN KEY ("image_id") REFERENCES "contents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "education_pins" ADD CONSTRAINT "education_pins_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "education_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "education_pins" ADD CONSTRAINT "education_pins_bought_by_id_fkey" FOREIGN KEY ("bought_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversion_numbers" ADD CONSTRAINT "conversion_numbers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banks" ADD CONSTRAINT "banks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_banks" ADD CONSTRAINT "manual_banks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cards" ADD CONSTRAINT "cards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contents" ADD CONSTRAINT "contents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
