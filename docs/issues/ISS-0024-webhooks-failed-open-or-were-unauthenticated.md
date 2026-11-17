# ISS-0024 — Webhooks failed open, or were not authenticated at all

Severity: **Critical** · Status: Fixed (Cebiz needs your confirmation of its signature scheme)
Affects: `POST /api/v1/wallet/manage-webhook-cebiz`, `manage-webhook-flutterwave`, `manage-webhook-monnify`, `manage-webhook`, `transactions/manage-transaction-webhook`
Where: `src/server/modules/wallet/wallet.controller.ts`, `transactions/transactions.controller.ts`

## What is wrong

1. **Cebiz: no authentication whatsoever.** Anyone who could guess a wallet id (ten digits taken from the end of a phone number) could POST a "transaction successful" event and credit that wallet.
2. **Flutterwave: `hash !== header` where `hash` is the configured secret.** With `FLUTTERWAVE_HASH_KEY` unset and no header, `undefined !== undefined` is false, so the request passed. The same handler also wrote the secret to the server log.
3. **Monnify: signed with `MONNIFY_SECRET_KEY` even when unset**, so anyone could sign with an empty key.
4. Paystack and the provider callback threw (500) instead of refusing when their key was missing, and compared signatures with `!==` (not constant time).

## Fix

`src/server/lib/webhook.ts`: `signatureValid` is constant time and fails closed (no secret or no header is never a match), used by all five handlers; the secret is no longer logged. **Cebiz now requires `CEBIZ_WEBHOOK_SECRET`** and verifies `x-cebiz-signature` = HMAC-SHA512 of the raw body; until the secret is set the endpoint answers 503. **Decision needed:** the codebase has no record of what Cebiz actually sends, so the scheme is the same one Paystack uses; confirm it with Cebiz (or tell me theirs) before relying on Cebiz funding, which is refused until then. Tests: `tests/unit/webhook-auth.test.ts` (each hole re-opened and caught).

## How it was found

Reading the code while fixing the register ([ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)); static analysis could not see it.
