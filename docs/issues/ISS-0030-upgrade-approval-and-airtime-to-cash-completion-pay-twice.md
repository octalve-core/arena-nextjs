# ISS-0030 — Approving an upgrade charges the fee twice if it runs twice, and completing an airtime-to-cash conversion pays out twice

Severity: High · Status: Fixed
Affects: `POST /upgrade/:id/approve`, `POST /upgrade/:id/decline`, `PUT /airtime/converter/:id` (mark completed)
Where: `src/server/modules/upgrade/upgrade.controller.ts` and `src/server/modules/airtime/airtime-converter.controller.ts`, now `upgrade.service.ts`, `airtime-converter.service.ts`, `become-agent.repository.ts`, `airtime-converter.repository.ts`

## What is wrong

1. **Both decisions were check-then-act.** Each read the request, checked that it was still unanswered, moved money, and only then marked it answered. Two clicks at the same moment (or a double-submitted request) both passed the check: the customer was charged the upgrade fee twice, or credited the airtime-to-cash payout twice.
2. **The balance was read, computed in JavaScript and written back** (`available: Number(wallet.available) - Number(amount)`, the family of [ISS-0025](ISS-0025-wallet-balance-updates-are-read-then-write.md)), so it also lost any change made in between.
3. **A decline could overwrite an approval.** Decline checked the status, then wrote "declined" unconditionally. An approval that took the fee in between ended as "declined", with the money gone and the customer upgraded.
4. **A fee that is not set wrote `NaN` into the wallet.** With no upgrade fee in the use case, `Number(undefined)` is `NaN`; the comparison "fee > balance" is false, so the debit went ahead and the balance became `NaN`. The same happened in the conversion when no conversion number existed for the network.
5. **A failed notification reported an error after the upgrade was done.** The fee was taken and the privilege changed, then a notification error answered 400, so the agent saw a failure for a completed upgrade and could try again.
6. The conversion's test-domain branch could never run (the handler already refuses the test domain).

## Fix

- The answer is a claim: `becomeAgentRepository.respond` and `airtimeConverterRepository.complete` change the status only while it is still unanswered and return the earlier document, or null. Only the request that wins moves money, and decline uses the same claim, so it cannot overwrite an approval (1, 3).
- The fee is `walletRepository.debit` (one guarded update; false when the money is not there, and the request is reopened), the payout is `walletRepository.credit`; both histories take their balances from what the database returned (2).
- A failure after the money moved gives it back exactly, removes the history it wrote and reopens the request (upgrade: also when the privilege cannot be saved).
- A missing fee or an amount that cannot be worked out is refused before anything moves (4). The notification is best effort and never fails or undoes the decision (5). The dead branch is gone (6).
- Tests: `tests/unit/upgrade-and-converter.test.ts` (18 tests; mutation-checked: dropping a claim condition, the guarded debit, a rollback step or the amount guard each fails a test).

## Decisions

1. **(Decided and fixed, 2026-12-23: refused.)** **A declined conversion could still be completed and paid.** `declinedUpdate` leaves `status: false`, and completing only checked `status`. Declining was also an unguarded write, so one made while the request was being completed marked a paid request "declined" (point 3 above had been fixed for upgrades only). Both now take only a request that is neither completed nor declined, the answer says which of the two got there first, and the screen disables both buttons on an answered request.

## Small changes made on the way

- The upgrade's wallet-history serial now carries the brand prefix like every other wallet history (it was a bare `WH|W`).
- The converter pays out `returnAmount` rounded to a whole naira, as before; the history shows the same amount the message does.

## How it was found

Moving the last money-writing modules onto services and the wallet repository ([ADR 0006](../adr/0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)); each point came out as the tests were written, and each guard was proven by removing it.
