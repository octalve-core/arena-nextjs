# 0010 — React 19 is the runtime

Status: Accepted
Decided by: project owner (answered question by question, 2026-11-15) · Date: 2026-11-15
Recorded: 2026-11-15

## Context

The first scaffold pinned React 18 (the legacy version). The Next.js 16 App Router uses its own bundled React 19 regardless, and warned that React 18 support is deprecated. The mismatch caused a real production crash: `react-toastify@9` relies on `defaultProps` on function components, which React 19 ignores, so the first toast (login success) rendered with an undefined transition ("Element type is invalid").

## Decision

Depend on `react@19`/`react-dom@19` and `@types/react@19`, and upgrade the libraries that need it: `react-toastify@11`, `framer-motion@12`. Replace the removed global `JSX` namespace augmentation with `React.JSX`, give `useRef` explicit initial values.

## Owner decision

Accepted. The four watch-list libraries stay. The full walkthrough (`pnpm walkthrough`) is the regression check for them on each dev to main promotion ([ADR 0013](0013-branches-dev-main-prod-promote-one-way.md)); each is upgraded when its code is next touched, or if it breaks.

## Alternatives Considered

- **Stay on React 18:** it is not what actually runs, and Next 17 drops it.

## Consequences

- Some pinned libraries are older than React 19 (`react-redux@8`, `redux@4`, `reactstrap@9.2.3`, `react18-otp-input`); the walkthrough exercises their main paths and they work, but each is a watch-item (open-items).
- `useSelector(state => state)` in the context provider logs a dev-only React-Redux warning (legacy pattern).
- **Revisit if:** A library on the watch-list breaks on a path the walkthrough does not cover.

## Enforced by

`pnpm typecheck`; e2e login (toast path) and page tours.
