# 0005 — Shared code lives in src/shared and imports nothing from client or server

Status: Accepted
Decided by: project owner (requested) · Date: 2026-11-15
Recorded: 2026-11-15

## Context

Client and server had duplicated helpers (`numberWithCommas` existed on both sides), duplicated magic strings (privilege levels appear ~120 times as literals) and implicit contracts (the `{error:[{msg,param}]}` body and the pagination envelope were produced by the API and consumed by the UI with no shared definition).

## Decision

`src/shared/` holds code that is valid in **both** the browser and Node: `format.ts` (`numberWithCommas`), `constants.ts` (`PRIVILEGES`, `Privilege`, `API_PRIVILEGES`), `types.ts` (`ApiErrorBody`, `Paginated<T>`). It must not import from `src/client` or `src/server`. The server's `api-helpers` re-exports the shared formatter and types its `ErrorResponse`/`pagination` with the shared types; the client context uses the shared formatter.

## Alternatives Considered

- **Duplicate per side:** drift (already happening).
- **Publish a package:** overhead for a single-repo app.

## Consequences

- One place to change a contract. Adoption is incremental: replacing the ~120 privilege literals is a follow-up (open-items).
- Anything placed here must be isomorphic (no `window`, no `fs`).
- **Revisit if:** Shared code needs a runtime dependency that exists on only one side.

## Enforced by

`tests/unit/shared.test.ts` (boundary test scans imports) and an ESLint `no-restricted-imports` rule scoped to `src/shared/**` in `eslint.config.mjs`.
