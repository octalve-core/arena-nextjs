# ISS-0041 — A payment the provider reported twice could be credited twice

Severity: High · Status: Fixed (provider webhooks and the app's own verify calls)
Affects: wallet funding by Paystack, Monnify, Flutterwave and Cebiz (webhooks), and the app's Paystack and Flutterwave verify calls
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

## Also fixed: the app's own "verify my card payment" calls

`fundWallet` (Paystack), `updateWalletFunding` (Paystack, after a PIN or OTP) and `fundWalletFlutterwave` had no check at all that a reference had been used: sending the same successful Paystack reference again credited the wallet again, and a payment reported by the app AND by the provider's webhook was credited twice. They now go through `recordFunding` with the same key as the webhooks, so the app and the provider's webhook protect each other (`tests/integration/in-app-funding.test.ts`: six identical requests at once, the webhook and the app at the same moment, a repeat request). Asking again for a Paystack payment already recorded answers success with the original history instead of an error (the customer's first answer may have been lost); Flutterwave keeps its "possible duplicate" refusal. Mutation check: giving the app a different key than the webhook fails 2 tests.

## Left

- `fundWalletMonnify` credits nothing (its code is commented out; the webhook credits), and `withdrawToExternalAccount` pays out of the agent's own Paystack balance and touches no wallet, so neither needs this.
- Referral bonuses on webhook fundings are not paid: the helper reads the payer from the request, and a webhook has no signed-in person (unchanged, ADR 0007).
