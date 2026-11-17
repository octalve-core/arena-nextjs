# ISS-0023 — The "OTP for registration" setting was ignored: users were always auto-activated

Severity: High · Status: Fixed
Affects: `POST /api/v1/user/register`
Where: `src/server/modules/user/user.controller.ts` (`RegisterUser`)

## What is wrong

`usecase` is one document (`UseCaseModel.findOne()`), and the first check reads it correctly (`usecase?.registration`). Six later checks read `usecase?.[0]?.otpRegistration`, indexing a document as if it were an array: always `undefined`. So whatever the agent chose in Settings, every new user was activated immediately with a wallet and no e-mail PIN, and the response never asked them to check their mail.

## Fix

The six reads use `usecase?.otpRegistration`. Deliberate behaviour change: with the setting enabled, registration now creates an inactive user, mails the PIN and waits for activation (`POST /user/otp`), as Settings says. Tests: `tests/unit/register-user.test.ts` (enabled: PIN mailed, no activation, no wallet; not enabled: activated with a wallet).

## How it was found

Reading the code while fixing the register ([ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)); static analysis could not see it.
