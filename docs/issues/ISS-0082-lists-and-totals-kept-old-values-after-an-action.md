# ISS-0082 — lists, counts and totals kept old values after an action

Severity: Medium · Status: Fixed
Affects: `/transactions`, `/users/purchase/:id`, `/notifications`, `/users`, `/users/upgrade`
Where: `manageTransaction` in `src/client/store/Actions/GeneralAction.ts`, `src/client/store/Reducer`, `src/client/components/Transactions/index.tsx`

## What was wrong

- After "fail" or "validate" the row kept saying "pending": the app put back the row it had sent, not what the server had made of it, and only in the list of all transactions, not in today's.
- Several deleted at once stayed on screen.
- The totals above the list were those from sign-in.
- "My transactions" never loaded for this month and for all time.
- Deleting a person or a notification left the count under the list as it was; a notification you send was counted as one received.
- Approving an upgrade left the same person's other request waiting on screen.

## Fix

After an action the app asks for the list on screen again, with the same search and filter, and for the totals. Counts follow what was added or removed.

## Tests

`tests/unit/lists-after-an-action.test.ts`, `e2e/authenticated.spec.ts`.

## How it was found

The full walkthrough of 2026-12-24 and the check of every page at three widths that followed it.
