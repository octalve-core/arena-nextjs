# ISS-0065 — a card payment above the card funding maximum was credited

Severity: Medium · Status: Fixed
Affects: card funding through Paystack, Flutterwave and the Monnify checkout, from the app and from their webhooks
Where: `src/server/modules/wallet/wallet.controller.ts`, `src/server/lib/payment-checks.ts`

## What was wrong

The maximum was checked before paying, on the amount the browser asked about, and not on what was paid. The Flutterwave app endpoint checked the amount written in the request. A larger payment was credited like any other.

## Fix

A checkout payment above the maximum is recorded and waits for the agent's approval, and the agent and the person are told. Nothing moves until then, and the referral bonus waits with it. A bank transfer into a virtual or dedicated account is not a card payment and has no card limit.

The amount compared is the one the gateway reports, never the browser's. For Paystack it is the amount asked for, so that a fee Paystack adds on top does not hold a payment of exactly the maximum.

**Changed behaviour:** the Flutterwave endpoint no longer refuses a payment already made for being above the maximum; it records and holds it. Asking for a payment reference above the maximum is still refused.

## Tests

`payment-security.test.ts`. The gateways are stand-ins: no live or sandbox gateway was called.

## How it was found

A security rescan.
