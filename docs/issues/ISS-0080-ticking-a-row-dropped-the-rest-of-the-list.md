# ISS-0080 — ticking a row dropped the rest of the list

Severity: Medium · Status: Fixed
Affects: `/transactions`, `/users` and every list with page numbers
Where: `src/client/components/Pagination.tsx`, `src/client/lib/pages.ts`, `TransactionsData` in `src/client/components/Transactions/index.tsx`

## What was wrong

- Ticking one transaction replaced the whole list by the ten rows on screen, so the other pages were gone until a reload.
- When a search made the list shorter than the page one was on, the page was empty and no number was marked.
- Row numbers started from 1 again on each page.

## Fix

A tick changes only its row. The page numbers are the app's own (`react-paginate` is gone) and go back to a page that exists. Numbers continue across pages.

## Tests

`tests/unit/page-buttons.test.ts`, `e2e/authenticated.spec.ts`.

## How it was found

The full walkthrough of 2026-12-24 and the check of every page at three widths that followed it.
