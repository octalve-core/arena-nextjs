# 0008: Services and repositories: pilot on airtime purchase

- **Period / Focus:** 2026-11-15
- **Status:** Done (pilot); rollout in progress
- **Assignee:** Claude (with the project owner)

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

Separate business logic from controllers and put all database access behind repositories ([ADR 0006](../adr/0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)), proving the approach on one money path before rolling it out: `POST /api/v1/airtime/buy`.

## 2. What was done and how it was checked

- **Characterization first.** `tests/unit/airtime-buy.test.ts` pins down what the handler does (refusals, PIN, balances, records, provider refusal and refund, test domain, API vs web answers) by asserting **final balances and records** against a stateful in-memory wallet, so the same tests hold across the refactor. Four of them were red on the old code (both rollbacks, the concurrent double-spend, the serial prefix): those were real bugs ([ISS-0025](../issues/ISS-0025-wallet-balance-updates-are-read-then-write.md)).
- **Layers.** `airtime.service.ts` holds the rules (plain inputs, no `req`/`res`, `ServiceError` for refusals); `airtime.controller.ts` is now validate, call, shape the answer; `src/server/repositories/` (`wallet`, `transaction`, `wallet-history`, `config`) is the only code touching the models. `lib/service-error.ts`, `lib/serial.ts` (a `nextSerialNo` that throws instead of answering the request) and `lib/brand.ts` are shared.
- **Money safety.** `walletRepository.debit` is one atomic guarded update; the service puts back exactly what it took on any failure after the debit. `tests/integration/wallet-repository.test.ts` runs ten concurrent debits against a real MongoDB.
- Mutation-checked: removing the guard, the rollback, the refund or the test/live separation each fails a test.

## 3. Done when

- [x] The 14 characterization tests pass before and after the move (10 unchanged behaviours; 4 bug fixes)
- [x] Concurrent debits are exact against a real database
- [x] The controller contains no business rules and no model calls
- [x] Rollout to the money flows ([task 0009](0009-services-and-repositories-money-flows.md)); the non-money modules are listed in [open-items](../open-items.md)

## 4. Notes for the rollout

- A purchase that the provider delivered but whose bookkeeping then fails is still **rolled back and refunded** (the legacy intent), which can give a user free airtime. Keeping the transaction and flagging it for reconciliation instead is a policy decision for the owner.
- `getSerialNo` remains for the controllers not yet moved; it now delegates to `nextSerialNo`.
