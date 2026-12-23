-- Three paths the legacy-issue fixes added to the Mongoose models after the first
-- migration was written (ISS-0046: wallet and pending history, ISS-0048: notifications). The parity test (tests/unit/postgres-schema-parity.test.ts) holds the two in step.

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN "from_admin" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "pending_histories" ADD COLUMN "banks" JSONB;

-- AlterTable
ALTER TABLE "wallets" ADD COLUMN "customeridentification" JSONB;
