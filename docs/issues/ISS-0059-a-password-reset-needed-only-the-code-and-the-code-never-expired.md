# ISS-0059 — a password reset needed only the code, and the code never expired

Severity: High · Status: Fixed
Affects: `PUT` and `POST /api/v1/user/reset-password`
Where: `src/server/modules/user/user.controller.ts` (`validateResetOtp`), `src/server/repositories/postgres/user.ts`

## What was wrong

The new password was accepted with the five-digit code alone. The code was looked up across every account, so any pending reset could be hit, the agent's included, and it stayed valid until it was used. The limit of ten wrong codes per address (ISS-0057) does not stop guesses spread over many addresses. In a test, a month-old code sent with no e-mail address from a new address changed the agent's password.

## Fix

- The request must name the e-mail address, and the code works only with it.
- A code is good for 30 minutes (`users.reset_code_issued_at`), and is six digits.
- Ten wrong codes for one account in a day lock its reset, from however many addresses they come.

**Changed contract:** `POST` now needs `email` beside `otp` and `password`. The web page sends it; any other client has to. Codes sent before the migration are refused: the person asks for another.

Somebody who knows an address can lock that account's reset for a day. The agent can still set the password.

Activation codes (`/user/otp`) are unchanged: they confirm an address and do not sign anyone in.

## Tests

`account-security.test.ts` (no address, another address, after half an hour, ten wrong ones from different addresses).

## How it was found

A security rescan, reproduced with a test before the fix. The old API behaves the same way.
