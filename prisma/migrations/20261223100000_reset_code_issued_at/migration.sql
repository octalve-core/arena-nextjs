-- A password reset code is good for a short while from when it was sent.
ALTER TABLE "users" ADD COLUMN "reset_code_issued_at" TIMESTAMPTZ(3);
