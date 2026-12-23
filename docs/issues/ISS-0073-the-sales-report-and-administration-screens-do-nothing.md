# ISS-0073 — the Sales Report and Administration screens do nothing

Severity: Medium · Status: Open
Affects: `/reports`, `/administration/*`
Where: `src/client/agent/reports/`, `src/client/agent/administration/`

## What is wrong

The Sales Report shows one invented row and a fixed total, and its date pickers cannot be changed. Administration is placeholder: one invented employee, a "create new" that saves nothing, an Admins page holding only its title, and a role list offering one invented name. Both came over from the old app.

## Behaviour now

Both are out of the agent's menu. The pages are still there for anyone who types the address (an agent only), and are unchanged.

## Suggested fix

Build them or delete them. Put them back in the menu (`src/client/store/Context.tsx`) only when they work.

## How it was found

The gap check of 2026-12-23.
