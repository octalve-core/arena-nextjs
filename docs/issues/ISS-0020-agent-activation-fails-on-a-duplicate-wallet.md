# ISS-0020 — Activating the first agent always failed (duplicate wallet), after mailing a dead password

Severity: High · Status: Fixed
Affects: activation of any agent created by `RegisterAgent` (setup wizard, `register-agent`), `POST /api/v1/user/otp`
Where: `src/server/modules/user/user.controller.ts` (`confirmEmail2`)

## What is wrong

`RegisterAgent` creates the agent's wallet at registration. `confirmEmail2` then creates a wallet for **every** account at activation, which violates the unique `wallets.user` index (`E11000 ... user_1 dup key`). Activation answers 400 and rolls the account back to "pending", **but the "Your login details" mail with the new password has already been sent**, so the agent is told a password that does not work. Ordinary users are unaffected (they have no wallet before activation).

## Fix

`confirmEmail2` reuses an existing wallet and skips creating a second Monnify reserved account for it. Tests: `tests/integration/first-run.test.ts` (one wallet after activation; the mutation "always create one" fails it).

## Still open (preserved)

The login-details mail is sent _before_ the remaining activation steps, so any other late failure would still mail a password that is then rolled back. Moving the mail to the end is a behaviour change left for review.

## How it was found

By the automated first-run walkthrough check on an empty database (see [ADR 0012](../adr/0012-first-run-setup-wizard-creates-the-first-agent.md)).
