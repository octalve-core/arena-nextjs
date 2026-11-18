# ISS-0047 — a customer can read anyone's transactions and delete other people's pending ones

Severity: High · Status: Open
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

## Suggested fix

- Read the `user` parameter only when the person is an agent; for anyone else ignore it (or answer 403).
- Invert the check: a customer may act only on a transaction whose `user` is theirs. Better, decide whether a customer should be able to delete a transaction at all (the UI does not offer it) and drop `PUT /:id` for customers if not.
- Change the three `LEGACY (ISS-0047)` tests in `tests/integration/transactions-controller.test.ts` with the fix, and add the cases "a customer cannot list someone else's transactions" and "a customer cannot delete someone else's transaction".

## How it was found

Writing the tests for the transactions module before moving it to repositories. The tests that pin the behaviour are named `LEGACY (ISS-0047)` and must be changed with the fix. The fix is a behaviour change and is deliberately not part of the refactor.
