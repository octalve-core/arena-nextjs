# ISS-0070 — a purchase interrupted half-way took the money and left no record

Severity: High · Status: Fixed
Affects: every purchase on the live domain
Where: `src/server/services/purchase.service.ts` (`open`), `src/server/modules/transactions/`

## What was wrong

The wallet was debited before the supplier was called, and the transaction was written after it answered. An app that stopped in between (a deploy, a crash, a function's time limit) left a smaller balance and nothing to say why.

## Fix

The debit, the pending transaction and the wallet history are one database transaction, finished before the supplier is called. The supplier's answer then settles that record.

While an answer is being waited for, confirm, fail and delete answer 409 for that purchase (bulk actions skip it), so it cannot be refunded under a delivery. The mark lapses after 60 s, so a purchase left by a stopped app can be settled by the agent.

## Tests

`purchase-safety.test.ts` (the record exists while the supplier is silent), `transactions-service.test.ts`.

## How it was found

The gap check of 2026-12-23, reproduced by stopping the app during a purchase.
