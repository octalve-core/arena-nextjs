# ISS-0053 — a customer could refund themselves by deleting a pending purchase

Severity: High · Status: Fixed
Affects: `PUT /api/v1/transactions` (delete several) and `PUT /api/v1/transactions/:id` (delete one), called by a customer or by an API-key reseller
Where: `src/server/modules/transactions/transactions.routes.ts`; handlers in `transactions.controller.ts` (`deleteMultipleTransaction`, `deleteTransaction`)

## What is wrong

The delete handlers refund a transaction that was **charged but never delivered** (no provider answer, or the provider's "pending" code 400) and remove its record. For an agent that is right: the agent has checked with the provider. The two routes above needed only a signed-in person, and `deleteMultipleTransaction` has always checked ownership correctly, so **a customer could delete their own pending purchase and be refunded at once**. The provider can still deliver a pending purchase afterwards: the customer then has both the goods and the money, and the provider's later callback finds no transaction to settle. A customer sees "pending" on their own screen, so nothing is needed but the API call. (The single-delete route checked ownership the wrong way round, [ISS-0047](ISS-0047-a-customer-can-read-anyones-transactions-and-delete-other-peoples-pending-ones.md), so for it the same refund worked on other people's purchases.)

## Fix

**Decision (conservative, owner to confirm):** deleting a transaction is the agent's tool, as the app's screens already have it (`/mark-delete`, agent-only). Both customer routes are now agent-only at the route (`UserAgentAuth`); a customer gets 403. The handlers keep their own-only check as a second line. Customers lose nothing the UI offered (it never offered this). If the owner wants customers to remove their own **failed** transactions from their history, that is a separate, small feature that must never refund a pending purchase.

Tests: `tests/integration/customer-access.test.ts` (a customer, on their own and on somebody else's pending purchase, is refused by all eight transaction-changing routes and nothing changes, nobody is refunded; the agent's routes still work). Mutation checks: each of the two routes opened to customers again fails the test.

## How it was found

Deciding, for ISS-0047, whether a customer should be able to delete a transaction at all.
