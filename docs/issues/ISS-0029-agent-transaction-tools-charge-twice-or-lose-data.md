# ISS-0029 — The agent's transaction tools (add, delete, confirm, provider callback) race, double-charge on rollback, and drop data

Severity: High · Status: Fixed (two behaviours need the owner's decision, below)
Affects: `POST /transactions/add-user-transaction`, `DELETE /transactions/:id`, bulk delete, mark-as-success (single and bulk), and the provider's status callback (`manageTransactionWebhook`)
Where: `src/server/modules/transactions/transactions.controller.ts` (was 2,706 lines), now `transactions.service.ts` plus `transaction.repository.ts`, `education.repository.ts`, `wallet-history.repository.ts`

## What is wrong

1. **Money moves twice or not at all when the same request arrives twice.** Confirming a pending purchase, deleting one, and the provider's "status changed" callback each read the transaction, checked its state, moved money, then wrote the new state. Two requests at the same moment both passed the check. A callback delivered twice credited a failed purchase twice, or debited a late success twice.
2. **Rollback of "add transaction" charged the person a second time.** When writing the record failed after the debit, the rollback subtracted the amount again instead of adding it back.
3. **Test-domain data entries produced `NaN`.** The data branch priced a plan from fields the test domain does not have.
4. **Education PINs were never marked as sold.** An agent-recorded education purchase took PINs from stock but left them unsold, so the same PINs could be sold again.
5. **The provider callback kept only some of what it was sent.** When a pending purchase became successful the token, units, PIN and voucher were written in separate updates that overwrote each other, so a customer could end up with a successful electricity purchase and no token.
6. **Bulk delete refunded differently from single delete.** Deleting several transactions skipped the refund that deleting one gives, so the same action cost the customer money depending on how it was done.

## Fix

- `transactions.service.ts` holds the rules; the controller only validates and answers. Nothing in the module writes a balance except through `walletRepository`.
- Every state change is a claim: `transactionRepository.changeIf(id, whileState, data)` updates only while the transaction is still in the state the check saw and returns the earlier document, or null. Only the request that wins moves money, and a rollback undoes exactly what that request did (1, 2).
- The data branch uses the same `priceFor` as the customer purchase (3). `educationRepository.markSold` is called with the PIN ids it took, and `markUnsold` on rollback (4). The callback stores `resData` with the token, units, PIN and voucher in one update (5). Single and bulk delete share one refund rule: refund when the purchase was charged and did not reach the customer; a delivered purchase (code 200) is kept (6).
- Tests: `tests/unit/transactions-service.test.ts` (25 tests, mutation-checked: removing a claim condition, the rollback, the PIN-count check or the delete claim each fails a test).

## Needs a decision

1. **(Decided and fixed in [ISS-0036](ISS-0036-pending-purchases-were-called-successful-and-charged-again.md): a pending purchase is charged once.)** **Pending purchases may be charged twice.** A customer's pending (code 400) purchase is debited when it is made. Confirming it, or the provider's success callback, debits again. The legacy design reads that way and the behaviour is kept, but it looks like a double charge. Decision needed: is a pending purchase already paid for?
2. **Education price for an agent-recorded purchase.** It follows the _agent's_ privilege and reads `reseller_price`, while the plan stores `resellerPrice` (so the reseller price is never found) and the person billed is the customer. Decision needed: bill by the customer's privilege and fix the field name?

## How it was found

Moving the module onto services and repositories ([ADR 0006](../adr/0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)); each point came out as the characterization tests were written, and the claim conditions were proven by removing them and watching the tests fail. Part of [ISS-0025](ISS-0025-wallet-balance-updates-are-read-then-write.md).
