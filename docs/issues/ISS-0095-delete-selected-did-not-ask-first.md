# ISS-0095 — "delete selected" did not ask first

Severity: Low · Status: Fixed
Affects: agents, on the transaction lists
Where: `src/client/components/Transactions/index.tsx`

## What was wrong

One click deleted every ticked transaction, and could refund some of them. There is no undo.

## Fix

A dialog says how many will be deleted and waits for "delete" or "Cancel".

## Not changed

"delete transaction" in a single transaction's dialog, "fail selected" and "validate selected" still act on one click.

## Tests

`e2e/authenticated.spec.ts`; the walkthrough confirms the dialog.

## How it was found

The full walkthrough.
