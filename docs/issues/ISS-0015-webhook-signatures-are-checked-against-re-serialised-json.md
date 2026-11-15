# ISS-0015 — Webhook signatures are computed over `JSON.stringify(parsedBody)`

Severity: Medium · Status: Open (preserved from legacy; hardening)
Affects: wallet and transaction webhooks
Where: `wallet/wallet.controller.ts:140`, `transactions/transactions.controller.ts:2522` and `:2696`

## What is wrong

The HMAC input is the re-serialised parsed body, not the raw bytes the provider signed.

## Behaviour

Works only while key order and whitespace survive a parse/stringify round trip. A provider that changes formatting would be rejected (fail-closed), but the check is not the byte-exact comparison the providers document.

## Suggested fix

Read the raw request text in the adapter, keep it on `req.rawBody` for webhook routes, and sign that.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).
