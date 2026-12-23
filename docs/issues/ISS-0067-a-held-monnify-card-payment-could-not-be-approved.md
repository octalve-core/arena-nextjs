# ISS-0067 — a held Monnify card payment could not be approved

Severity: Medium · Status: Fixed
Affects: `PUT /api/v1/wallet/manage-pending-history/:id`
Where: `src/server/modules/wallet/wallet.service.ts` (`resolvePending`)

## What was wrong

Approving a held card payment looked its history up by the reference Paystack or Flutterwave sends. Monnify sends neither, so approval answered "Pending history not found". A checkout payment made by bank transfer was not listed for approval at all. The old API does the same.

## Fix

The funding record's own link to its history is used, and the provider's reference only for a record without one. A held checkout payment is listed with the card payments, however it was paid.

## Tests

`payment-security.test.ts`.

## How it was found

While building the hold for ISS-0065, which needs approval to work for every gateway.
