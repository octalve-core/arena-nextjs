-- What an employee's account is for ("support", "finance", "marketing": src/shared/staff.ts). NULL is an account with
-- no limits of this kind: every customer, and every administrator (ADR 0017).
ALTER TABLE "users" ADD COLUMN "staff_role" TEXT;

-- Only an account that works for the site can have one. Written by hand: the Prisma schema language cannot say it.
ALTER TABLE "users" ADD CONSTRAINT "users_staff_role_agents_only"
	CHECK ("staff_role" IS NULL OR ("privilege" = 'agent' AND "staff_role" <> ''));
