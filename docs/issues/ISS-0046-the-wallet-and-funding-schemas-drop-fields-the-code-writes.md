# ISS-0046 — the wallet and funding schemas drop fields the code writes

Severity: Medium · Status: Open
Affects: Paystack customer-identification events; withdrawals to a bank account
Where: `src/server/models/wallet.model.ts` (no `customeridentification`), `src/server/models/pending-history.model.ts` (no `banks`)

## What is wrong

Two writes name a field the schema does not have, and Mongoose (strict mode) drops it without an error:

1. **`customeridentification`** on the wallet: `WebhookLinkPaystack` stores Paystack's customer-identification result (`customeridentification.success` / `.failed`, with the reason) on the person's wallet. Nothing is stored.
2. **`banks`** on the funding record of a withdrawal: `withdrawToExternalAccount` records who the money was sent to (`reciever_name`, `bank_name`, `account_number`, `bank_code`). Nothing is stored.

## Behaviour

- A withdrawal's record says an amount left for somebody, with no trace of **which account** (only Paystack's own copy has it). For money that has left, that is the one thing a record must hold.
- The identification result is lost; for a failed one the agent and the person still get the notification, so nothing is silently wrong, but the wallet never shows the state.

## Suggested fix

Declare both fields (`customeridentification: { type: Object }`, `banks: { type: Object }`). In the PostgreSQL schema they are `jsonb` columns, so declare them there from the start. The test `tests/integration/wallet-funding-paths.test.ts` pins today's behaviour as `LEGACY (ISS-0046)`; change those two assertions with the fix.

## How it was found

Writing the integration tests for the wallet's webhook and withdrawal handlers (the same result before and after the move to repositories).
