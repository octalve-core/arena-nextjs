# ISS-0073 — the Sales Report and Administration screens do nothing

Severity: Medium · Status: Fixed
Affects: `/reports`, `/administration/*`
Where: `src/client/agent/reports/`, `src/client/agent/administration/`

## What was wrong

The Sales Report showed one invented row and a fixed total, and its date pickers could not be changed. Administration was a placeholder: one invented employee, a "create new" that saved nothing, an Admins page holding only its title, and a role list offering one invented name. Both came over from the old app. From 2026-12-23 both were out of the agent's menu.

## Behaviour now

On 2026-12-30 the owner chose to build them:

- **Sales report** (`/reports`): the sales of a day, month or year in Nigerian time, with the number, amount and profit for each kind of product, from `GET /transactions/sales-report`.
- **Administration** (`/administration`): lists administrators and employees, invites a new one by e-mail, changes a role, and switches an account off or on, through `/staff`. Employees can do only what their role allows ([ADR 0017](../adr/0017-what-staff-may-do-is-one-shared-table-and-anything-else-is-refused.md)).
- **Funding approvals** (`/wallets/approvals`), new: finance can approve or decline held funding without the wallet tools.
- Both are back in the agent's menu, and an employee sees only the entries of their role.

## Found when the screens were tried, and fixed

- Customer support and finance got an empty customer profile page: it read the list of all customers, which they may not load. It now asks for the one person.
- A screen reader could not follow the totals of the sales report.
- The invitation e-mail gave the code but not where to enter it.

## How it was found

The gap check of 2026-12-23.
