# ISS-0066 — Paystack's fee was credited, and its webhook ignored "auto fund" off

Severity: Medium · Status: Fixed
Affects: `POST /api/v1/wallet/manage-webhook`, and approving a held Paystack card payment
Where: `src/server/modules/wallet/wallet.controller.ts`

## What was wrong

- The app endpoint credited a payment less Paystack's fee; the webhook credited all of it. Which arrived first decided what the wallet got.
- A payment held from the app kept the amount with the fee in it, and approval credited that.
- With "auto fund" off, the webhook credited the wallet anyway.

The old API does all three.

## Fix

Every path keeps and credits the amount less the fee, and the webhook holds a payment when "auto fund" is off. The webhook's record is now listed with the card fundings; it was listed with the virtual-account ones.

## Tests

`payment-security.test.ts`, `in-app-funding.test.ts`.

## How it was found

Reading the funding paths side by side. The first was noted during a security rescan.
