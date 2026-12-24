# ISS-0040 — A change to money was several writes with hand-written undo, so a crash or a failed undo could leave it half done

Severity: High · Status: Fixed (the agent's bulk bonus is still undone by hand)
Affects: purchases, the agent's transaction actions, wallet top-ups and transfers, upgrades, airtime-to-cash, referral bonuses
Where: `src/server/lib/transaction.ts`, `src/server/repositories/*`, `src/server/services/purchase.service.ts`, `src/server/modules/{transactions,wallet,upgrade,airtime}/*.service.ts`, `src/server/services/referral.service.ts`

## What was wrong

A purchase debited the wallet, wrote the transaction, wrote the history and credited the commission as separate writes, and on a failure tried to undo them one by one. If the process stopped between two writes, or an undo itself failed, the person was charged with no record, or had a record with no charge. ISS-0029's double refund lived in exactly this code.

## Decision (owner, 2026-11-16)

[ADR 0014](../adr/0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md): stay on MongoDB, run it as a replica set, and make each money change one transaction.

## Fix

- `inTransaction(work)`: everything the repositories write inside is committed together or not at all. The session travels in an `AsyncLocalStorage`, so a repository cannot forget it. MongoDB's own retry on a write conflict is used; a standalone server is refused loudly.
- The services listed in the ADR use it; their rollback code is deleted.
- `docker-compose.yml` starts a single-node replica set (the container listens on 27018 so the address it announces is the one the app uses); CI and the walkthrough use it.

## Tests

`tests/integration/unit-of-work.test.ts` (real replica set): a failure injected after each step of a purchase, a transfer, a refund, a delete, an upgrade and a conversion leaves nothing behind; twelve requests at the same moment move money once. Mutation check: making `inTransaction` run the work without a transaction fails 11 of them. Unit tests use an emulation of a unit of work.

## Left

The agent's bonus to many people. The funding handlers in `wallet.controller.ts` were finished in [ISS-0041](ISS-0041-a-payment-the-provider-reported-twice-could-be-credited-twice.md).
