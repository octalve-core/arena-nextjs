# ISS-0037 — The first agent is not flagged as an administrator, so checks that ask only for that flag disagreed with the ones that ask for the agent

Severity: High (the delete guard), Medium (the rest) · Status: Fixed
Affects: the dashboard's "today" count, the referral list, notices of customer requests, deleting accounts
Where: `src/shared/roles.ts`, `src/server/modules/wallet/wallet.controller.ts`, `src/server/modules/user/user.controller.ts`, `src/client/components/Referral.tsx`

## What was wrong

The setup wizard creates the first agent with `privilege: "agent"` and `isAdmin: false`. Some code asks for the agent (`privilege`), some asks for `isAdmin`, and the two answered differently for the owner:

1. **Anyone with the agent privilege could delete the owner.** "Admins cannot be deleted" was only enforced for accounts that were both `isAdmin` and an agent or super admin. The owner is not flagged, so another agent could delete the owner's account (with its wallet and history).
2. The dashboard's monthly totals were site-wide for an agent but its "today" count counted only the agent's own purchases (it asked `isAdmin`).
3. The referral list and the airtime-to-cash notices asked `isAdmin` (fixed in [ISS-0035](ISS-0035-held-transfers-conversion-notices-and-agent-screens.md)).

## Decision (owner, 2026-11-16)

The agent counts as an administrator everywhere.

## Fix

`src/shared/roles.ts` holds the rules once: `seesAllRecords` (agent or administrator), `isProtectedAccount` (agent or super admin, flagged or not) and `todaysSalesFilter` (the dashboard count). Tests: `tests/unit/roles.test.ts`, mutation-checked (the guard letting an agent through; the count always own; the count never own).

The education and direct-data price rules also test `isAdmin` ("administrators pay the plain price"); for an agent this makes no difference (an agent is neither a reseller nor a top user), so they are left as they are.

## How it was found

Walkthrough: the owner could not see "All Referred User", and no customer request notified them (WT-030).
