# ISS-0073 — the Sales Report and Administration screens do nothing

Severity: Medium · Status: In progress (built, not yet checked in a browser: [task 0010](../tasks/0010-sales-report-administration-and-legal-pages.md))
Affects: `/reports`, `/administration/*`
Where: `src/client/agent/reports/`, `src/client/agent/administration/`

## What was wrong

The Sales Report showed one invented row and a fixed total, and its date pickers could not be changed. Administration was a placeholder: one invented employee, a "create new" that saved nothing, an Admins page holding only its title, and a role list offering one invented name. Both came over from the old app. From 2026-12-23 both were out of the agent's menu.

## Behaviour now

On 2026-12-30 the owner chose to build them. On the branch `feat/legal-reports-administration`:

- **Sales report** (`/reports`): the sales of a day, month or year in Nigerian time, with the number, amount and profit for each kind of product, from `GET /transactions/sales-report`.
- **Administration** (`/administration`): lists administrators and employees, invites a new one by e-mail, changes a role, and switches an account off or on, through `/staff`. Employees can do only what their role allows ([ADR 0017](../adr/0017-what-staff-may-do-is-one-shared-table-and-anything-else-is-refused.md)).
- **Funding approvals** (`/wallets/approvals`), new: finance can approve or decline held funding without the wallet tools.
- Both are back in the agent's menu, and an employee sees only the entries of their role.

## Left to do

Look at the screens in a browser, change the tests that still say these screens are hidden, and record them in the walkthrough. The steps are in [task 0010](../tasks/0010-sales-report-administration-and-legal-pages.md).

## How it was found

The gap check of 2026-12-23.
