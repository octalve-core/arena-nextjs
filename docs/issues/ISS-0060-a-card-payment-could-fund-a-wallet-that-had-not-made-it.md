# ISS-0060 — a card payment could fund a wallet that had not made it

Severity: High · Status: Fixed
Affects: `POST /api/v1/wallet/manage-paystack`, `/manage-flutterwave`, `/manage-webhook`, `/manage-webhook-flutterwave`
Where: `src/server/modules/wallet/wallet.controller.ts`, `src/server/lib/payment-checks.ts`

## What was wrong

- The two app endpoints credited the signed-in person with any successful payment that had not been credited yet: nothing checked whose it was or in what currency.
- The Paystack reference went into the gateway's URL as typed, so it could name another of the gateway's addresses, called with the merchant's key.
- The Flutterwave webhook took the amount and the person from the request (it needs the webhook secret).
- The Paystack webhook counted another currency's figures as naira.

## Fix

A payment is credited only when the gateway confirms it is a successful naira payment by that account's e-mail address. The reference is validated and encoded, and the figures come from the gateway's answer.

**Changed behaviour:** a card payment made with an e-mail address other than the account's is refused.

## Tests

`payment-security.test.ts`. The gateways are stand-ins: no live or sandbox gateway was called.

## How it was found

A security rescan, reproduced with tests before the fix.
