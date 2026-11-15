# 0001 — One Next.js app serves the frontend and the API

Status: Accepted
Decided by: project owner (requested) · Date: 2026-11-15
Recorded: 2026-11-15

## Context

The platform was two repositories: a Create React App frontend (`Data-Arenna`) and an Express + Mongoose API (`Data-Arenna-Api`), deployed separately and joined by CORS and a configurable base URL. The owner asked for a new Next.js + TypeScript project (new repo, `arena-nextjs`) containing **both**, leaving the legacy repos untouched.

## Decision

Frontend and API live in one Next.js 16 app. The API is served by a single catch-all route handler (`src/app/api/v1/[...path]/route.ts`) under the unchanged `/api/v1/*` paths. The browser calls it on the same origin (`NEXT_PUBLIC_BASE_URL` empty).

## Alternatives Considered

- **Keep two deployables, port only the frontend:** rejected by the owner; keeps CORS, two pipelines and two env sets.
- **Rewrite the API as idiomatic route handlers per endpoint:** 132 route/method pairs and ~21k lines of payment logic; too risky to rewrite while porting. See [ADR 0002](0002-express-compatible-adapter-keeps-the-controllers-unchanged.md).

## Consequences

- One build, one deploy, no CORS in normal use, shared types/constants ([ADR 0005](0005-shared-code-lives-in-src-shared-and-imports-nothing-from-client-or-server.md)).
- The API now scales with the web tier; in-process rate-limit/cache state is per instance ([open-items](../open-items.md)).
- Provider webhooks and reseller API keys only need a host change; paths are identical.
- **Revisit if:** A load profile where API and web must scale independently (then split behind the same paths).

## Enforced by

`src/app/api/v1/[...path]/route.ts`; unit tests `tests/unit/api-dispatch.test.ts`; e2e `API contract` specs.
