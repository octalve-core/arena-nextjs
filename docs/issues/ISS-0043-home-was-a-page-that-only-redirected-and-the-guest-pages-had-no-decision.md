# ISS-0043 — `/home` was a page that only redirected, and the guest pages had no decision

Severity: Low · Status: Fixed
Affects: signed-in people typing `/home`; the walkthrough's list of pages nothing links to
Where: `src/client/shell/Routes.tsx`, `src/client/shell/ToDashboard.tsx` (was `src/client/agent/home.tsx`), `src/client/portal/home.tsx` (deleted)

## What was wrong

- WT-010: `/home` was a routable page for both agents and customers that did nothing but send them to `/dashboard`, and nothing linked to it. The agent's front page used the same component to send the agent to the dashboard, so the file could not simply be deleted.
- WT-009: the guest pages `/about`, `/services`, `/blogs`, `/contact`, `/home` and six alternative landings are not linked from anywhere in this deployment (the site header that links them is not rendered).

## Decision (owner, 2026-11-17)

Keep the guest pages; drop the `/home` redirect.

## Fix

- The portal `home` page is deleted. The agent's redirect is no longer a page: it is `shell/ToDashboard.tsx`, used only by the front page when an agent is signed in. Signed in, `/home` is now the not-found page.
- The guest pages stay; their rows in `not-demonstrable.json` record the decision (reachable by address only; other brands' deployments render the header that links them).
- Tests: `tests/unit/page-registry.test.ts` (no `/home` page for signed-in roles, the guest pages stay; mutation check: re-registering `portal/home` fails it), `tests/unit/dashboard-layout.test.ts`.

## Left

Nothing.
