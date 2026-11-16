# ISS-0035 — Held wallet transfers could not be answered, conversion requests told nobody, and several agent screens were unusable

Severity: High · Status: Fixed (one owner decision open: see below)
Affects: wallet transfers while "automatic wallet funding" is off, airtime-to-cash requests, the agent's referral list, the converter, manual bank accounts, find transactions, the wallet forms
Where: `src/client/components/Wallets/index.tsx`, `src/client/components/Converter.tsx`, `src/client/components/Referral.tsx`, `src/client/agent/wallets/{manual,find-transactions}.tsx`, `src/server/modules/airtime/airtime-converter.controller.ts`, `src/server/modules/upgrade/upgrade.controller.ts`, `src/server/modules/user/user.controller.ts`

## What is wrong

1. **A transfer held for approval could never be approved.** With "automatic wallet funding" disabled, a customer's wallet transfer is stored as pending until the agent answers it. The agent's "pending history" tab that lists them was commented out, so the setting stranded the customer's request. Even with the tab restored, the Approve and Decline buttons were drawn inside a wrapper with zero height and clipped (a `col` and a line-clamp class inside a column layout), so they could not be seen or pressed.
2. **The receiver in the pending-transfer dialog carried the sender's first name** ("Owner Tunde" for a transfer from Tunde Bello to Ada Owner). The agent decides on that screen.
3. **A customer's airtime-to-cash request notified nobody.** It looked for users with `isAdmin: true`; the first agent is created with `isAdmin: false`. Upgrade requests looked for `privilege: "agent"`, so the two kinds of request disagreed.
4. **The agent could not open the list of referred users.** The "All Referred User" button, and the server's "all cases" switch, were for `isAdmin` only; the owner is an agent, not an administrator.
5. **Unlabelled or unnamed controls**: the converter's form labels pointed at the id `name`, its row buttons were icons without names, the manual-account copy and delete icons were clickable SVGs with no name, the find-transactions labels used a different letter case than their fields' ids, the wallet form (direct debit, manual top-up, transfer) existed twice and neither copy linked its labels, and held-transfer rows were clickable `<div>`s a keyboard could not reach.
6. "Mobile Number add successfully" (the converter number saved message).
7. The Paystack address was written into eight call sites. Bank lists and account-name lookups therefore always left the machine, even in a test or demo.

## Fix

- (1, 2) The tab is back for agents; the buttons sit in a plain button group; the receiver's name comes from the receiver (`personName`, `src/client/lib/person.ts`, tested in `tests/unit/person-name.test.ts`). Rows are buttons (Enter or Space opens them).
- (3) One helper tells every agent: `notifyAgents` (`src/server/modules/notification/notify-agents.ts`), used by both request kinds. Test: `tests/unit/notify-agents.test.ts` (an agent who is not an administrator is told; customers are not).
- (4) `seesAllRecords` (`src/shared/roles.ts`) is used by the referral screen and the server. Test: `tests/unit/roles.test.ts`.
- (5) Labels are linked, icon controls are buttons with names, the two wallet forms are one (`src/client/agent/wallets/manual.tsx`).
- (6) Wording fixed.
- (7) `PAYSTACK_API_ENDPOINT` (default `https://api.paystack.co`) through `paystackBaseUrl()`. Test: `tests/unit/paystack-base.test.ts`. The walkthrough points it at its mock provider.

Mutation-checked: `person-name`, `notify-agents`, `roles`. The restored tab, the buttons and the dialog are covered by the walkthrough, which approves one held transfer and declines the other and checks the receiver's name on the dialog.

## Needs an owner decision

The first agent is `isAdmin: false` and a few other places still ask `isAdmin` only: the wallet dashboard's "today" figures count the whole site for administrators and only the caller's own transactions otherwise (`wallet.controller.ts` around lines 1727 and 1887), and education and direct-data prices skip the reseller/top-user discount for administrators only. Whether the agent should count as an administrator everywhere is not clear from the code (WT-032).

## How it was found

Walkthrough sections 8 to 11: customer converter requests, the agent answering them, held transfers, the referral list.
