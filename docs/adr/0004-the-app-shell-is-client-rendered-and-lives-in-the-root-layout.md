# 0004 — The app shell is client-rendered and lives in the root layout

Status: Accepted
Decided by: project owner (answered question by question, 2026-11-15) · Date: 2026-11-15
Recorded: 2026-11-15

## Context

The legacy SPA touches `window`, `localStorage` and jQuery at module scope and routes with react-router. In the Next.js App Router, route segments are keyed by their URL parameters, so a catch-all **page** (`app/[...slug]/page.tsx`) is a different segment for `/login` and `/dashboard`, while layouts above it persist. Hosting the SPA in a page would therefore risk rebuilding the whole app (Redux-connected tree, toasts, modals) on each navigation. This was adopted as a design precaution; the post-login crashes found by the browser walkthrough turned out to have other causes (React 19 vs `react-toastify@9`, see [ADR 0010](0010-react-19-is-the-runtime.md), and a hand-removed React node, below).

## Decision

`AppHost` (`src/client/shell/AppHost.tsx`) is rendered by the **root layout**, which persists across navigations. It dynamically imports the app with `ssr: false` and mounts it once; the app then follows the URL itself (`shell/Routes.tsx`, `shell/PageRender.tsx`). `/` is the one server-rendered page (`app/page.tsx` → `Landing`) for signed-out visitors on `DataArena`/`Spike Mobile` deployments, so crawlers and link previews get real HTML; returning signed-in visitors are handed to the app after hydration. The `#app-preloader` node is React-owned and is hidden with CSS, never removed by hand.

## Owner decision

Accepted as is. Revisit trigger: marketing pages beyond `/` need search visibility.

## Alternatives Considered

- **Full SSR of every page:** needs the legacy code to be SSR-safe (module-scope `window`, redux/context init) and is a separate project.
- **Page-level mount:** remounts on navigation (the bug above).

## Consequences

- The authenticated product has no SSR/SEO benefit (it does not need it); the landing page does.
- Deployments that use the older `Home` landing variant (not DataArena/Spike) are still client-rendered at `/`.
- The page folders are still the legacy components; moving them to server components is incremental future work.
- **Revisit if:** Marketing pages beyond `/` need SEO, or the legacy module-scope browser access is removed.

## Enforced by

e2e specs: SSR landing HTML (`is in the first HTML response`), `landing → login navigation`, UI login + tours (they fail on remounts).
