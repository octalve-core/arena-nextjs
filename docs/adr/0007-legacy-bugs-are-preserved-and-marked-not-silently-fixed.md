# 0007 — Legacy bugs are preserved and marked, not silently fixed

Status: Proposed
Decided by: implementation (pending owner review) · Date: 2026-11-15
Recorded: 2026-11-15

## Context

Compiling the old JavaScript as TypeScript and running the browser walkthrough exposed real defects in the legacy API (undefined variables, a missing method, duplicate object keys that make earlier keys dead). Several are on payment paths. There are no controller tests, so any behavioural change is unverified.

## Decision

A port must not change money-moving behaviour unreviewed. Each defect is kept as-is and marked with `// @ts-expect-error LEGACY BUG: ...` at the exact line, and logged in [issues/](../issues/README.md) with route, evidence and a suggested fix. Fixes happen as separate, reviewed, tested changes. Deliberate deviations (robustness or security fixes) are listed in [legacy-repos.md](../legacy-repos.md).

## Alternatives Considered

- **Fix on the way through:** hides behaviour changes inside a mechanical port.
- **Ignore them:** loses information; the markers also stop the build once someone fixes the line.

## Consequences

- The markers are build-enforced: a fixed line fails with 'Unused @ts-expect-error' until the marker is removed.
- Users keep hitting these defects until the issues are scheduled.
- **Revisit if:** Controller-level tests exist for the affected endpoint.

## Enforced by

TypeScript `@ts-expect-error` semantics (`pnpm typecheck`).
