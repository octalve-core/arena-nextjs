# 0017 — What staff may do is one shared table, and anything not in it is refused

Status: Proposed
Decided by: (awaiting owner review) · Date: 2026-12-30
Recorded: 2026-12-30

## Context

The Administration screens ([ISS-0073](../issues/ISS-0073-the-sales-report-and-administration-screens-do-nothing.md)) need employees with limited rights. The app had one kind of account that works for the site: the privilege `agent`, which may do everything.

## Decision

- An account with the privilege `agent` and no `staff_role` is an **administrator**: no limits. With a `staff_role` it is an **employee**, who may do only what [`src/shared/staff.ts`](../../src/shared/staff.ts) lists for that role.
- The server checks that table once, inside the sign-in check (`UserAuth`, through `src/server/middleware/staff-access.ts`). A route nobody listed is refused, so a new route starts closed to employees. The screens read the same table to leave out what would be refused.
- The **owner** is the oldest agent account. Nobody can change or disable it, and nobody can change their own role or access.
- A staff account is always a new account, never a customer's one promoted. It is switched off, never deleted.

| Role             | May                                                                                                              | May not                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Customer support | Look up customers and purchases, write to one, suspend or restore, reset a password, PIN or blocked sign-in      | Move money, change an e-mail or telephone           |
| Finance          | Read customers, purchases, figures and the sales report; settle pending transactions; approve or decline funding | Credit or debit a wallet, or give a bonus, directly |
| Marketing        | Notify all customers, edit the frequently asked questions                                                        | See customers, purchases or money                   |

## Alternatives Considered

- **A new privilege for each role:** about 110 places compare `privilege` with a literal. One missed would open or close something without anybody noticing.
- **Permissions stored per person and edited on a screen:** more to build and to get wrong, and nobody asked for it.
- **Promoting a customer:** a customer has a balance, purchases and a referral code, and the site's own money goes to the oldest `agent` account.

## Consequences

- What each role may do is our proposal. Changing it is an edit to the table and to the expectations in its test.
- Settling a transaction and approving a funding now record who did it. Before, nobody was recorded.
- An administrator can create more administrators.
- What the server sends customer support about a transaction still includes the profit. The screens leave it out.
- **Revisit if:** one person needs two roles, or the owner wants to define roles without a release.

## Enforced by

`tests/integration/staff-access.test.ts` (sends every route as every role, with a hand-written list of routes no employee may ever call), `tests/integration/staff-module.test.ts`, and the database check `users_staff_role_agents_only` (`tests/postgres/schema-constraints.test.ts`).
