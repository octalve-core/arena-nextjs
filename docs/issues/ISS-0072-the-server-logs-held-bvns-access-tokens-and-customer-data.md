# ISS-0072 — the server logs held BVNs, access tokens and customer data

Severity: High · Status: Fixed
Affects: registration, the reserved account, purchases, the payment and supplier webhooks
Where: `src/server/modules/user/user.controller.ts`, `wallet.controller.ts`, `transactions.controller.ts`, `purchase.service.ts`

## What was wrong

Whole responses, errors and request bodies were printed: BVN, date of birth and the Monnify access token at registration; the customer's e-mail and the supplier's answer (electricity tokens included) at each purchase; payment details at each webhook and card funding.

## Fix

Those lines are gone, or are structured log lines (`log`, `logError`) with a status, a code and our own references only.

## Still to do

- Logs written before this fix may hold those values. Delete them where they are kept, and treat a logged Monnify token as exposed (change the Monnify secret).
- The old API logs the same way. This change does not touch it.
- Other `console.log` calls remain ([open items](../open-items.md#operations)). Only the paths above were reviewed.

## Tests

`register-user.test.ts`.

## How it was found

The gap check of 2026-12-23, the logging reproduced with made-up values.
