# ISS-0025 — Wallet balances are changed read-then-write: concurrent purchases spend the same money twice, and several rollbacks use the wrong arithmetic

Severity: High · Status: Fixed (every balance change goes through `walletRepository`; a guard test keeps it that way)
Affects: every flow that debits or credits a wallet
Where: `src/server/modules/*/*.controller.ts` (about 57 single-line sites, and more written across several lines, in wallet, transactions, electricity, education, airtime PIN, cables, data, upgrade, converter)

## What is wrong

1. **Double-spend.** The balance is read, a new value is computed in JavaScript, and it is written back (`available: Number(wallet.available) - Number(amount)`). Two requests at the same moment read the same balance and both write `balance - amount`: two purchases succeed and the wallet is debited once. The refund path has the same shape, so concurrent refunds and debits lose updates.
2. **Wrong rollback arithmetic** (the family of [ISS-0008](ISS-0008-fund-wallet-rollback-uses-an-undefined-amount.md)). In `buyAirtimePlan`'s final `catch`, the "refund" set `available` to `wallet.available - amount` (the value the debit had already written, so nothing was refunded) and _added_ the commission it should have removed; the test-domain branch over-credited by `amount`.
3. Serial numbers were built from `AGENT_ACCOUNT_NAME` with no fallback, so an unset name produced the literal text `undefined|TN|A|...`.

## Fix

`src/server/repositories/wallet.repository.ts` is now the only code that changes balances, and every change is one atomic update: `debit` is `findOneAndUpdate({ user, balance: { $gte: amount } }, { $inc: -amount })` and returns null when the money is not there; `credit` and `addCommission` are `$inc`. The airtime purchase (`airtime.service.ts`) uses it and puts back exactly what it took, on every failure after the debit. Serials use the brand fallback. Tests: `tests/unit/airtime-buy.test.ts` (14 characterization tests of final balances and records, mutation-checked), `tests/integration/wallet-repository.test.ts` (ten concurrent debits against a real MongoDB: exactly three succeed).

## Rollout

Every module that changes a balance now does it through `walletRepository` from a service, with the claim pattern (a state change that only the winning request can make, then the money, then the records, and an exact undo on failure): airtime, data, cables, electricity, education and airtime PINs (the shared purchase service), the wallet module's bonuses, transfers, top-ups, deductions and approvals, the agent's transaction tools ([ISS-0029](ISS-0029-agent-transaction-tools-charge-twice-or-lose-data.md)), the upgrade fee and the airtime-to-cash payout ([ISS-0030](ISS-0030-upgrade-approval-and-airtime-to-cash-completion-pay-twice.md)). The remaining wallet reads, openings and PIN or provider-identity writes also moved onto the repository.

`tests/unit/wallet-boundary.test.ts` fails if any file outside `src/server/repositories/` imports the wallet model, or computes a balance and writes it back, so a new read-then-write cannot be added without that test going red.

## How it was found

While reading `buyAirtimePlan` for the services/repositories pilot ([ADR 0006](../adr/0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)); static analysis could not see it.
