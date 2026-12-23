# ISS-0047 — a customer can read anyone's transactions and delete other people's pending ones

Severity: High · Status: Fixed
Affects: `GET /api/v1/transactions` (the `user` parameter) and `PUT /api/v1/transactions/:id` (a customer's delete)
Where: `src/server/modules/transactions/transactions.controller.ts`, `getTransactions` and `deleteTransaction` (with `failTransaction` and `successTransaction`, which share the check but are agent-only routes)

## What is wrong

Two access checks are wrong, both in the code before and after the move to repositories (ADR 0007: preserved, recorded, pinned in tests).

1. **Reading.** `getTransactions` limits a list that is not `type=all` to the signed-in person's own transactions, and then, when the request carries `user=<id>`, **replaces that limit with the id from the request**. The parameter is meant for agents; nothing checks who is asking. A customer who sends `?type=data&user=<someone's id>` gets that person's data transactions (reference, amount, description, the properties of the purchase such as meter or phone number).
2. **Deleting.** The check "a customer may only touch their own transaction" is written the wrong way round:

   ```ts
   if (req.user.privilege !== "agent")
   	if (findTrans.user.toString() === req.user._id.toString())
   		return ErrorResponse(
   			res,
   			400,
   			"Transaction not found for user transaction",
   			"id"
   		);
   ```

   A customer is **refused their own** transaction and **allowed anyone else's**. On `PUT /api/v1/transactions/:id`, which needs only a signed-in person, a customer can delete another person's transaction that did not complete (a delivered one is refused). When that transaction was charged and pending, the delete also refunds the owner and removes the record while the provider may still deliver it.

## Behaviour

- Customer A lists customer B's transactions of one type by passing B's id.
- Customer A deletes B's failed or pending transaction by id. Ids are not secret (they appear in lists an agent shares and in support requests), but they are not guessable either, which limits how easily it is used.
- The app's own screens do not use the customer's delete route: they call `/:id/mark-delete`, which is agent-only, where the wrong check is harmless because an agent skips it. `failTransaction` and `successTransaction` have the same wrong check and are agent-only too.

## Fixed in

Branch `fix/security-and-legacy-issues` (pull request into `dev`).

- **Reading.** `getTransactions` answers **403** ("Only an agent can list another person's transactions", `param: user`) when a person who is not an agent names somebody else in `user` (for any type, `all` included). Naming themselves is still fine; an agent may name anyone, as before. The client never sends `user` for a customer (no screen passes it to the list), so no screen is affected. 403, not "ignore it": a quiet fallback to their own list would hide the attempt.
- **Ownership.** In `deleteTransaction`, `failTransaction` and `successTransaction` the check is the right way round: a person who is not an agent may act only on a transaction whose `user` is theirs. Somebody else's is answered **404 "Transaction not found"**, exactly like an id that does not exist, so the answer does not confirm that the id belongs to a real transaction.
- **Decision (conservative, owner to confirm): customers do not delete, fail or confirm transactions at all.** The app's screens offer those actions to agents only (`/:id/mark-delete`, `/mark-delete`, `/:id/mark-success`, `/:id/mark-fail`, all agent-only routes). The two customer-reachable delete routes, `PUT /api/v1/transactions/:id` and `PUT /api/v1/transactions` (several at once), are now **agent-only at the route** (`UserAgentAuth`), not just own-only: see [ISS-0053](ISS-0053-a-customer-could-refund-themselves-by-deleting-a-pending-purchase.md), where even the correct own-only rule lets a customer get a refund for a purchase the provider may still deliver. The handlers keep their own-only check as a second line.

Tests: `tests/integration/customer-access.test.ts` (real dispatcher and tokens: a customer cannot list someone else's transactions of any type, cannot delete, fail or confirm anyone's, own included, by any of the eight routes, nothing changes and nobody is refunded; the agent's routes still work) and the four former `LEGACY (ISS-0047)` tests in `tests/integration/transactions-controller.test.ts`, now asserting the fixed behaviour (list, delete, fail, confirm; plus the "cannot delete a successful transaction" test now uses the customer's own transaction, since someone else's is "not found" first). Mutation checks, each failing at least one test: the list guard removed, each of the three ownership checks inverted again, each of the two delete routes opened to customers again.

## Suggested fix (as written when the issue was found)

- Read the `user` parameter only when the person is an agent; for anyone else ignore it (or answer 403).
- Invert the check: a customer may act only on a transaction whose `user` is theirs. Better, decide whether a customer should be able to delete a transaction at all (the UI does not offer it) and drop `PUT /:id` for customers if not.
- Change the three `LEGACY (ISS-0047)` tests in `tests/integration/transactions-controller.test.ts` with the fix, and add the cases "a customer cannot list someone else's transactions" and "a customer cannot delete someone else's transaction".

## How it was found

Writing the tests for the transactions module before moving it to repositories. The tests that pin the behaviour are named `LEGACY (ISS-0047)` and must be changed with the fix. The fix is a behaviour change and is deliberately not part of the refactor.
