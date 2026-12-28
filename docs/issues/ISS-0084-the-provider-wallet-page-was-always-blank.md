# ISS-0084 — the provider wallet page was always blank

Severity: Medium · Status: Fixed
Affects: `/wallets/provider`
Where: `src/client/agent/wallets/provider.tsx`

## What was wrong

The page asked for the figures of the transactions page and waited for its own, which never came: three tabs with nothing under them. The legacy app has the same fault. The API for it, `/wallet/manage-wallet-provider`, worked but was never called.

## Fix

The page asks for its own figures.

## Tests

`e2e/authenticated.spec.ts`.

## Left

The API also returns BudPay's totals, which the page does not show: nothing in the app takes payments through BudPay.

## How it was found

The full walkthrough of 2026-12-24 and the check of every page at three widths that followed it.
