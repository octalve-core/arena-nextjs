# ISS-0022 — Paystack webhook lookups never matched: replayed events credited twice

Severity: High · Status: Fixed
Affects: `POST /api/v1/wallet/manage-webhook` (public; called by Paystack, which retries)
Where: `src/server/modules/wallet/wallet.controller.ts` (`WebhookLinkPaystack`)

## What is wrong

The pending-payment lookups used keys with optional chaining inside the string: `"data?.authorization?.authorization_code"` (charge) and `"data?.transfer_code"` (transfer). MongoDB treats those as field names that do not exist, so the lookup never matched. Consequences:

1. Every `charge.success` took the "payment nobody has seen" path and **credited the wallet again on every delivery** (Paystack retries on timeouts). The other three webhooks (Monnify, Flutterwave, Cebiz) dedupe on a transaction-unique reference; this one did not.
2. The branch for a known pending payment (including the `dataRes` defect, [ISS-0002](ISS-0002-paystack-webhook-references-an-undefined-datares.md)) was unreachable.
3. Transfer events never updated their pending record.

Fixing the key to the card's `authorization_code` would have been wrong too: it identifies a card, not a payment, so a second payment on the same card would have looked "already done" and not been credited.

## Fix

Charge events are matched by the **transaction reference**, in both shapes a pending record can have (`data.reference`, written by the webhook; `data.data.reference`, written by the client-verify path), the same convention as the other webhooks. Transfer events match `data.transfer_code`. Both lookups are skipped when the event carries no reference (Mongoose turns an `undefined` query value into `null`, which would match any record without one).

Behaviour change, deliberate: a replayed event no longer credits twice, and a known pending payment is now completed by the webhook instead of being credited as a new one. Tests: `tests/unit/wallet-fixes.test.ts` (each fix is covered by a test that fails when the fix is undone).

## How it was found

Reading the handler while fixing [ISS-0002](ISS-0002-paystack-webhook-references-an-undefined-datares.md); the register's static analysis could not see it.
