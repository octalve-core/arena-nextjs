# ISS-0068 — the Monnify webhook credited events that reported no payment

Severity: Medium · Status: Fixed
Affects: `POST /api/v1/wallet/manage-webhook-monnify`
Where: `src/server/modules/wallet/wallet.controller.ts` (`WebhookMonnify`)

## What was wrong

The webhook checked the signature and then credited any event that carried a settlement amount for a known person. It did not look at the event's type, its payment status or its currency. Monnify sends payouts, refunds, settlements and rejected payments to the same address. The old API does the same.

## Fix

Only a `SUCCESSFUL_TRANSACTION` in naira whose `paymentStatus` is `PAID`, `OVERPAID` or `PARTIALLY_PAID` funds a wallet; a part or over payment is credited with what arrived. Anything else is answered 200, so that it is not sent again, and nothing is recorded.

## Tests

`payment-security.test.ts`.

## How it was found

Reading the webhook while applying the card funding limit (ISS-0065).
