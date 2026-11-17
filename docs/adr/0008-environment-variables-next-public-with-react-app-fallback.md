# 0008 — Environment variables: NEXT_PUBLIC_* with a REACT_APP_* fallback

Status: Accepted
Decided by: project owner (answered question by question, 2026-11-15) · Date: 2026-11-15
Recorded: 2026-11-15

## Context

CRA exposed `REACT_APP_*` to the browser (82 references to `REACT_APP_AGENT_NAME` alone). Next.js exposes only `NEXT_PUBLIC_*`, inlined at build time. Existing deployments already have `REACT_APP_*` configured.

## Decision

Source code uses `process.env.NEXT_PUBLIC_*`. `next.config.ts` maps every `REACT_APP_X` that is set to `NEXT_PUBLIC_X` when the latter is unset, so an existing env file works unchanged. `NEXT_PUBLIC_BASE_URL` defaults to empty (same origin). Server secrets never carry the public prefix. One legacy typo is preserved: `REAC_APP_PROVIDER_NAME` ([ISS-0013](../issues/ISS-0013-reac-app-provider-name-typo.md)).

## Owner decision

Accepted, with an end date for the fallback. The build prints a deprecation warning listing every `REACT_APP_*` variable it maps (`next.config.ts`, `src/shared/legacy-env.ts`, `tests/unit/legacy-env.test.ts`), and the fallback is removed once the legacy deployments have migrated their env files.

## Alternatives Considered

- **Hard rename with no fallback:** breaks existing deployments on first deploy.

## Consequences

- Public values are fixed at build time; a runtime change needs a rebuild.
- **Revisit if:** All deployments have migrated their env files.

## Enforced by

`next.config.ts`; `.env.example` lists every variable the code reads.
