# ISS-0058 — anyone could have a flood of code e-mails sent to someone else

Severity: Medium · Status: Fixed
Affects: `PUT /api/v1/user/reset-password` and `PATCH /api/v1/user/resend-otp`
Where: `src/server/middleware/code-request-limit.ts`, `src/server/lib/code-limits.ts`

## What was wrong

Both endpoints are open to anyone and mail a code to the address named in the request. Nothing limited them except the mount's general rate, so a visitor could fill a person's inbox (and use up the site's daily mail allowance) and could ask for many people's codes in a minute.

## Fix

A middleware in front of both routes (and in front of `UserLoginTimer`, which answers 404 for an unknown e-mail on the reset route and would otherwise hide those requests from any counter): it refuses an e-mail that is not text, and counts the request per e-mail address (five in 15 minutes) and per address of the requester (30 in 15 minutes). It counts whether or not the person exists, so the limit tells a visitor nothing about who has an account.

(Not changed here: the answers still say "User does not exist" for an unknown e-mail, as the sign-in does. The screens show that message. Removing it is a product decision; the per-requester limit bounds how fast it can be used to list accounts.)

## Tests

`public-code-endpoints.test.ts`: a sixth request for the same address is 429 and nothing more is mailed, for both the reset and the activation code; one address asking for 35 different people's codes is stopped. Each guard was mutation-checked.

## How it was found

The route authorization audit.
