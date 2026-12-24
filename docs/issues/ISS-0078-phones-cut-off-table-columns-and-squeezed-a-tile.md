# ISS-0078 — on phones table columns were cut off and a tile was squeezed

Severity: Medium · Status: Fixed
Affects: every table under a `.bland` header (transactions, statistics, users ...), `/wallets`
Where: `src/client/styles/app.css`, `TableScroll` in `src/client/utils/index.tsx`, `src/client/agent/wallets/index.tsx`

## What was wrong

A table is a row of equal columns. At phone width five or six columns are too narrow for their words, which were cut off ("RECIPIEN", "SUCCESSF", "Electricit"). The "direct debit" tile is a button and, unlike the links beside it, did not fill its column.

## Fix

On screens under 768 px a table scrolls sideways and each column is at least 90px, enough for a phone or meter number; rows stay in line because the width depends on the number of columns, not on their text. Longer text, such as an email or a data plan's description, stays on one line and ends in "…". The transaction lists and the upgrade requests, whose rows can hold nothing that takes focus, scroll inside a box the keyboard can reach. Rows that already stack on phones (data plans) are left alone. The tile fills its column.

A browser without CSS `:has()` (released before 2023) keeps the old layout.

## Tests

`e2e/authenticated.spec.ts` checks at 390 px that no number is cut off and nothing is cut off without a "…", that the page itself does not scroll sideways, that the arrow keys scroll the table, and that the tiles are one width.

## Left

On a wide screen a long description still shows part of a second line under its "…", as it did before.

## How it was found

The gap check of 2026-12-23.
