# ISS-0013 — `REAC_APP_PROVIDER_NAME` typo disables two UI blocks

Severity: Low · Status: Fixed
Affects: wallet pages (client)
Where: `src/client/components/Wallets/index.tsx:1206` and `:1425`

## What is wrong

The condition reads `process.env.REAC_APP_PROVIDER_NAME` (missing `T`), which is never set.

## Behaviour

The `=== 'Spike Mobile'` blocks never render, whatever the configuration.

## Fix

`NEXT_PUBLIC_PROVIDER_NAME`. Deliberate behaviour change for deployments whose provider is "Spike Mobile": the two blocks that never rendered now render. Tests: `tests/unit/env-names.test.ts` (no `REAC_APP_`/`REACT_APP_` in code; every public variable read is documented in `.env.example`).

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).
