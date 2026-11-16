# ISS-0041 — A payment the provider reported twice could be credited twice

Severity: High · Status: Fixed for the four provider webhooks (the in-app funding handlers still to do)
Affects: wallet funding by Paystack, Monnify, Flutterwave and Cebiz (webhooks)
Where: `src/server/modules/wallet/funding.service.ts`, `src/server/modules/wallet/wallet.controller.ts` (the four `Webhook*` handlers), `src/server/models/pending-history.model.ts`, `src/server/repositories/pending-history.repository.ts`

## What was wrong

A webhook looked for an earlier record of the payment ("have I seen this reference?"), and only then credited and wrote the record. Providers deliver the same event again whenever they are unsure it arrived, and sometimes twice at the same moment. Two deliveries both found nothing, both credited the wallet, and both wrote a record: the person was paid twice. The credit, the history and the record were also separate writes, so a failure between them left money moved with no record (and the retry then credited again). The history's "balance" was read before the credit, not from what the database said it became.

## Decision (owner, 2026-11-16)

Part of [ADR 0014](../adr/0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md): money changes are one transaction each.

## Fix

- `recordFunding`: the credit, the wallet history and the funding record are one unit of work. The record carries a unique key, `<provider>:<provider reference>` (a partial unique index: older records are untouched); of simultaneous deliveries the database lets one through and throws the others' work away, credit included.
- `settleFunding`: a card payment recorded as pending and confirmed by the provider is settled with a conditional update (not yet a success), in the same unit of work as its credit.
- A referral bonus or a notice that fails after the funding was kept no longer fails the webhook (and so no longer makes the provider retry).
- A success event with no reference, or for a person with no wallet, is refused and writes nothing.

## Tests

`tests/integration/unit-of-work.test.ts` (real replica set): the same reference delivered eight times at once credits once; signed Paystack and Monnify webhooks delivered five and three times at once credit once; a failure writing the record keeps no credit; a held funding moves no money. Mutation checks: a non-unique index fails 4 of them, a settle without its condition fails 1.

## Left

The in-app funding handlers (`fundWallet`, `updateWalletFunding`, `fundWalletFlutterwave`, `fundWalletMonnify`) and `withdrawToExternalAccount` still write through models with hand-written undo, and do not set the funding key, so a payment confirmed both by the app and by the webhook is still protected only by the earlier "have I seen it" lookup. Referral bonuses on webhook fundings are not paid: the helper reads the payer from the request, and a webhook has no signed-in person (unchanged, ADR 0007).
