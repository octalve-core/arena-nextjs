# ISS-0025 — Wallet balances are changed read-then-write: concurrent purchases spend the same money twice, and several rollbacks use the wrong arithmetic

Severity: High · Status: Partly fixed (airtime purchase done; the rest moves onto the repository as each module is migrated)
Affects: every flow that debits or credits a wallet
Where: `src/server/modules/*/*.controller.ts` (about 57 single-line sites, and more written across several lines, in wallet, transactions, electricity, education, airtime PIN, cables, data, upgrade, converter)

## What is wrong

1. **Double-spend.** The balance is read, a new value is computed in JavaScript, and it is written back (`available: Number(wallet.available) - Number(amount)`). Two requests at the same moment read the same balance and both write `balance - amount`: two purchases succeed and the wallet is debited once. The refund path has the same shape, so concurrent refunds and debits lose updates.
2. **Wrong rollback arithmetic** (the family of [ISS-0008](ISS-0008-fund-wallet-rollback-uses-an-undefined-amount.md)). In `buyAirtimePlan`'s final `catch`, the "refund" set `available` to `wallet.available - amount` (the value the debit had already written, so nothing was refunded) and _added_ the commission it should have removed; the test-domain branch over-credited by `amount`.
3. Serial numbers were built from `AGENT_ACCOUNT_NAME` with no fallback, so an unset name produced the literal text `undefined|TN|A|...`.

## Fix

`src/server/repositories/wallet.repository.ts` is now the only code that changes balances, and every change is one atomic update: `debit` is `findOneAndUpdate({ user, balance: { $gte: amount } }, { $inc: -amount })` and returns null when the money is not there; `credit` and `addCommission` are `$inc`. The airtime purchase (`airtime.service.ts`) uses it and puts back exactly what it took, on every failure after the debit. Serials use the brand fallback. Tests: `tests/unit/airtime-buy.test.ts` (14 characterization tests of final balances and records, mutation-checked), `tests/integration/wallet-repository.test.ts` (ten concurrent debits against a real MongoDB: exactly three succeed).

## Still open

The same pattern remains in the other flows listed above. Each is fixed when its module is moved onto `walletRepository` (see [open-items](../open-items.md)); until then they keep the legacy behaviour.

%b## How it was found

While reading `buyAirtimePlan` for the services/repositories pilot ([ADR 0006](../adr/0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)); static analysis could not see it.
