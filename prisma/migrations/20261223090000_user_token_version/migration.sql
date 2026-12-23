-- AlterTable
-- Goes up when the password changes. A sign-in token carries the number it was issued under, and only the
-- current one is accepted, so a change of password ends the sessions that came before it.
ALTER TABLE "users" ADD COLUMN     "token_version" INTEGER NOT NULL DEFAULT 0;
