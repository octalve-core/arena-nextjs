# ISS-0021 — The menu (sidebar) only existed on `/dashboard`

Severity: High · Status: Fixed
Affects: every signed-in page except `/dashboard` (agent and user)
Where: `src/client/shell/Routes.tsx` (`showDashboardLayout`)

## What is wrong

`showDashboardLayout` was `auth?.user && location.pathname === "/dashboard"` (identical in the legacy app). Every other signed-in page rendered without the sidebar and headers, so after the first click from the dashboard the only way to navigate was the browser's Back button.

## Fix

`hasDashboardLayout(pathname, signedIn)` (`src/client/shell/layout.ts`): every signed-in page gets the chrome except the home path and guest-only pages (login, register, activate, setup, about...). Unit test: `tests/unit/dashboard-layout.test.ts`.

## How it was found

By the automated full walkthrough (see [ADR 0013](../adr/0013-branches-dev-main-prod-promote-one-way.md) and docs/tasks).
