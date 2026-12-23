# ISS-0045 — a search that matches nobody lists everything in the funding lists

Severity: Low · Status: Fixed
Affects: `GET /api/v1/wallet/manual-approval` (funds waiting for the agent) and `GET /api/v1/wallet/funding-history` (fundings by provider)
Where: `src/server/repositories/pending-history.repository.ts`, `withSearch` (was in `wallet.controller`)

## What is wrong

The search box finds fundings of the people whose name, e-mail or telephone number contains the word, or whose amount equals it. When the word is not a number and matches nobody, the list of conditions is empty, and an empty `$or` is dropped by Mongoose: **the search is not applied and every funding is listed**.

## Behaviour

An agent who searches for a customer who does not exist (or mistypes the name) sees the whole list, not "nothing found", and may read the first row as the customer's.

## Suggested fix

When the search is given and no condition can match, answer an empty list (an impossible condition, or return early). In the PostgreSQL stage the query is rewritten anyway; make it right there and add the test.

## How it was found

Writing the tests for the wallet lists (the same behaviour in the code before and after the move to repositories). It is pinned in `tests/integration/wallet-lists.test.ts` as `LEGACY (ISS-0045)`: the test must be changed with the fix.

## Fixed in

Branch `fix/security-and-legacy-issues` (pull request into `dev`). A search that matches nobody now lists nobody (`withSearch` in `pending-history.repository.ts` answers an impossible condition, `_id $in []`), with a total of zero. The two `LEGACY (ISS-0045)` assertions in `tests/integration/wallet-lists.test.ts` now assert the empty list and the zero total.
