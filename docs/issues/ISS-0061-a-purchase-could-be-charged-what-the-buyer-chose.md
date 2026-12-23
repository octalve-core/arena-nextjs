# ISS-0061 — a purchase could be charged what the buyer chose

Severity: High · Status: Fixed
Affects: the cable, education and airtime PIN purchases
Where: `src/server/modules/cables/cables.service.ts`, `education.service.ts`, the airtime PIN handler

## What was wrong

- A cable type with no listed packages, a listed one misspelt included, was charged the amount in the request.
- Education PINs and airtime PINs could be bought in fractional quantities.
- Buying an airtime PIN did not honour an `Idempotency-Key` header, as the other purchases do.

## Fix

Only STARTIMES, which has no packages, may name its amount. Quantities are whole numbers. The airtime PIN route honours the header. That protects only a client that sends it: the web app sends none, for any purchase.

## Tests

`payment-security.test.ts`. What the upstream provider delivers for a misnamed package was not tested.

## How it was found

A security rescan, reproduced with tests before the fix.
