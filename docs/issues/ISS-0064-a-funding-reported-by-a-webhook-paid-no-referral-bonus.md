# ISS-0064 — a funding reported by a webhook paid no referral bonus

Severity: Low · Status: Fixed
Affects: the Paystack, Monnify and Flutterwave webhooks
Where: `src/server/modules/wallet/wallet.controller.ts` (`payReferralAfterFunding`)

## What was wrong

The bonus was looked up for the signed-in person, and a webhook has none. A card funding paid a bonus or not depending on whether the app or the webhook reported it first; a bank transfer never did. The old API does the same.

## Fix

A webhook pays the bonus for whoever's wallet it funded. A funding is still recorded once, so the bonus is paid once.

The Cebiz webhook pays no bonus, as before: the old API never tried to there.

## Tests

`payment-security.test.ts`.

## How it was found

A security rescan, reproduced with a test before the fix.
