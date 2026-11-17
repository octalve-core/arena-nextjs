# ISS-0027 — After every manual top-up the app asks for the pending history without saying which one, and gets a 404

Severity: Low · Status: Fixed
Affects: the agent's Wallet pages (manual top up, bonus, transfer)
Where: `src/client/store/Actions/GeneralAction.ts` (`manageWallet`), `src/client/store/Actions/UserActions.ts` (`loadAllPending`)

## What is wrong

`manageWallet("wallet", …)` ends with `dispatch(loadAllPending())`, with no type. The server's `GET /wallet/manage-pending-history` needs `virtual`, `card` or `transfer` and answers anything else with `404 Wallet fund type not valid`, so the call has never been able to work. It also built the URL from a multi-line template literal, so the query string contained line breaks and tabs.

For a person nothing visible happens (the error is swallowed), but every top-up, bonus and transfer sends a request that can only fail, and a 429 on that request shows an error toast.

## Fix

`loadAllPending` sends nothing when it has no type, and builds its query with `URLSearchParams`. The pending lists are still loaded by the pages that show them, with a type. Test: `tests/unit/pending-history.test.ts` (fails on the old action).

## How it was found

The walkthrough's "top up the customer's wallet" step recorded `GET /api/v1/wallet/manage-pending-history answered 404`.
