# 0009: Services and repositories: every flow that moves money

- **Period / Focus:** 2026-11-15
- **Status:** Done
- **Assignee:** Claude (with the project owner)

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

Roll the airtime pilot ([task 0008](0008-services-and-repositories-pilot-airtime.md)) out to every flow that debits or credits a wallet, so no module changes a balance except through `walletRepository` ([ADR 0006](../adr/0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md), [ISS-0025](../issues/ISS-0025-wallet-balance-updates-are-read-then-write.md)).

## 2. What was done and how it was checked

Four stages, each committed with its own tests:

1. **Purchases.** A shared purchase engine (`src/server/services/purchase.service.ts`: PIN, funds, atomic debit, serial, provider call, failed-transaction record with refund, records, commission, optional referral bonus, rollback) with one service per product (airtime PIN, data, cables, electricity, education). 23 tests.
2. **Wallet module.** `wallet.service.ts`: moving bonus, referral and commission to the spendable balance, the agent's bonuses, top-ups, deductions, transfers, and approval of held fundings. Every funding webhook credits through `walletRepository.credit`. 22 tests.
3. **Transactions.** The agent's add, delete, confirm-pending and the provider's late status change, as claims (`changeIf`) so only the winning request moves money ([ISS-0029](../issues/ISS-0029-agent-transaction-tools-charge-twice-or-lose-data.md)). 25 tests.
4. **Upgrade fee and airtime-to-cash.** Approve, decline and complete as claims ([ISS-0030](../issues/ISS-0030-upgrade-approval-and-airtime-to-cash-completion-pay-twice.md)); `openWallet` replaces four copies of the wallet-ID loop; the last wallet reads and writes moved onto the repository. 18 + 3 tests, and `tests/unit/wallet-boundary.test.ts`.

The pattern everywhere: claim the state change (a conditional update that returns the earlier document or null), move the money in one atomic update, write the records with the balances the database reported, and on any failure put back exactly what was done. Every guard was proven by removing it and watching a test fail (mutation checks, run from backup copies).

## 3. Done when

- [x] No file outside `src/server/repositories/` imports the wallet model (guard test)
- [x] No file outside the wallet repository computes a balance and writes it back (guard test)
- [x] Each stage's tests fail when its claim, guard or rollback is removed
- [x] tsc, lint and the full unit suite pass

## 4. Not done here

- The non-money modules still call models directly (list in [open-items](../open-items.md)); none touch a balance.
- `tests/integration/wallet-repository.test.ts` (real MongoDB) covers the repository's atomicity; the services are tested against in-memory stand-ins that emulate `$inc`, `$gte` and conditional updates.
- Owner decisions raised along the way: pending purchases charged again on confirm or callback, the education reseller price, and completing a declined conversion (see ISS-0029 and ISS-0030).
