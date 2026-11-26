# ISS-0057 — the five-digit codes could be guessed at the mount's call rate

Severity: High · Status: Fixed
Affects: `POST /api/v1/user/otp` and `POST /api/v1/user/reset-password`
Where: `src/server/modules/user/user.controller.ts`, `src/server/lib/code-limits.ts`

## What was wrong

The activation and password-reset codes are five characters, and the endpoints that take them are open to anyone. The only limit was the mount's general rate (300 calls a minute per address), which is no limit on guessing: a code that is alive can be found in about three hours from one address, and a password reset needs nothing but the code (and the e-mail is not needed: the code alone names the account).

## Fix

Wrong codes are counted per address across both endpoints: ten in 15 minutes, then 429 for that address even with the right code. A right code does **not** clear the count (a person who owns one valid code, for example their own sign-up, must not be able to buy back guesses with it). The limit is checked before the code is looked up. The counts are kept in PostgreSQL (`rate_limits`, 2026-11-26), so they are shared by every server process: the limit is ten however many processes there are (it used to be in each process's memory, and the real limit was the number of processes times ten). Test: `tests/postgres/rate-limit-repository.test.ts` (a second process still knows the count).

## Tests

`public-code-endpoints.test.ts`: ten wrong codes from one address on either endpoint and the eleventh try is 429 even with the right code; another address is unaffected; a right code does not buy back the guesses. Each guard was mutation-checked.

## How it was found

The route authorization audit.
