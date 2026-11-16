# ISS-0036 — A purchase the provider had not finished was called "successful", could be charged twice, and failing it kept the customer's money

Severity: High · Status: Fixed
Affects: every product purchase (airtime, data, cables, electricity, education, recharge cards) when the provider answers "accepted, not finished" (code 400); the agent's validate and fail actions (single and bulk); the provider's status callback
Where: `src/server/services/purchase.service.ts`, `src/server/modules/transactions/transactions.service.ts` and `.controller.ts`, `src/server/lib/transaction-money.ts`, `src/server/models/transaction.model.ts`

## What was wrong

1. **Pending was stored as successful.** The customer is charged when they buy. A provider answer of "pending" (code 400) was stored with `status: true`, so the customer's history and the agent's list said "successful" for something that might never be delivered, and the agent's bulk actions (which need `status: false`) could not reach it.
2. **Validating it charged the customer again.** Confirming a pending purchase, one by one or in bulk, took the amount from the wallet a second time; so did the provider's "now successful" callback. That is right for a purchase the provider refused with "retry later" (the money had been refunded) and wrong for one the customer had already paid for. The two were indistinguishable: both are `status: false` with code 400.
3. **Failing it kept the money.** The agent's "fail transaction" (one or many) marked a paid-for pending purchase failed and did not refund it, and the provider's "now failed" callback for one only changed the record. The customer paid for something marked failed.
4. **The agent's Users list showed balances from sign-in.** The list is fetched once when the agent signs in and was not fetched again when Users was opened, so a refund, a charge or a top-up the agent had just made did not show until they signed in again. Found by the walkthrough checking the balance after failing a pending purchase.

## Decision (owner, 2026-11-16)

Store a pending answer as pending and charge once. Confirming it, or the provider saying it succeeded, changes its state only. Failing it, or the provider saying it failed, refunds the person.

## Fix

- A transaction now says whether its money is taken: `charged` (`src/server/lib/transaction-money.ts`, `isCharged`). Transactions written before the flag follow `status`, exactly as before, so there is nothing to migrate.
- A purchase the provider accepted but has not finished is stored `status: false, charged: true`; one it refused is `status: false, charged: false`; a finished one is `status: true, charged: true`.
- `confirmPending`, the new `failPending` and `applyProviderUpdate` move money only as far as `isCharged` of the transaction they claimed says (confirm and "now successful" charge a refunded one and nothing more; fail and "now failed" refund a paid one and nothing more). Each is claimed with a conditional update, so pressing twice or a callback delivered twice moves money once; a failure after the claim puts the record back.
- Deleting a pending purchase refunds it when it was paid for (by `isCharged`, not `status`).
- The bulk validate and bulk fail now reach every pending purchase, not only the refused ones.
- Opening Users fetches the list again (`src/client/components/Users/index.tsx`); the walkthrough reads the balance after each step of the transactions chapter, which fails without it.
- Tests: `tests/unit/transactions-service.test.ts` (confirm, fail, delete, callback, each for a paid and a refunded pending purchase, old rows, concurrent requests), `tests/unit/airtime-buy.test.ts` (a pending answer is stored pending and charged once), `tests/unit/transaction-money.test.ts`. Eight mutations (storing pending as successful; confirm charging a paid one; fail not refunding; callback charging or not refunding; delete deciding by `status`; the flag not cleared on fail; a refusal marked charged) each fail a test.

## Not changed

The agent's commission on a purchase is paid when the purchase is made and is not taken back if a pending purchase later fails (it was never taken back when a delivered purchase was reversed either). Whether it should be is a separate decision.

## How it was found

The walkthrough's two pending purchases (WT-020): the list said "successful" and validating them lowered the balance by 100 each time. Closes the first decision in [ISS-0029](ISS-0029-agent-transaction-tools-charge-twice-or-lose-data.md).
