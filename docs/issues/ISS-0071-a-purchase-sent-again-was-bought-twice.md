# ISS-0071 — a purchase sent again was bought twice

Severity: Medium · Status: Fixed
Affects: the web app's purchases
Where: `src/client/lib/purchase-attempt.ts`, `src/client/store/Actions/GeneralAction.ts`

## What was wrong

The server honours an `Idempotency-Key` header, but the web app never sent one. A customer who tried again after a lost or slow response bought twice. The buttons only stop a double click.

## Fix

Each intended purchase gets a key, kept in the browser until a clear answer arrives (at most 10 minutes). No response, a 502, 503 or 504, or "still processing" keeps it, so trying again cannot charge twice. The answer to a repeat says that nothing was charged again. The server exposes `Idempotency-Replayed` so that the app can tell.

## Limits

API callers have to send the header themselves. A repeat from another browser or device, or after 10 minutes, is a new purchase.

## Tests

`purchase-attempt.test.ts`, `purchase-safety.test.ts`.

## How it was found

The gap check of 2026-12-23.
