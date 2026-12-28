# ISS-0093 — some rows and tiles react to the mouse only

Severity: Low · Status: Open
Affects: people who use a keyboard
Where: `src/client/components/Products` (price lists), `Transactions/index.tsx`, `Wallets/index.tsx`, `src/client/utils/index.tsx`

## What is wrong

About 40 places put `onClick` on a `div`, `span` or `p`. The Tab key does not reach them, so for example a row in the price list cannot be opened, and a password cannot be shown, without a mouse. The accessibility check does not report this.

## Fix

Not made yet: make each one a button, or put one button in the row that does the same.

## How it was found

While fixing ISS-0090.
