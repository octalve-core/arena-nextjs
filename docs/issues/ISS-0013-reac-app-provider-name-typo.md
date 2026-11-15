# ISS-0013 — `REAC_APP_PROVIDER_NAME` typo disables two UI blocks

Severity: Low · Status: Open (preserved from legacy)
Affects: wallet pages (client)
Where: `src/client/components/Wallets/index.tsx:1206` and `:1425`

## What is wrong

The condition reads `process.env.REAC_APP_PROVIDER_NAME` (missing `T`), which is never set.

## Behaviour

The `=== 'Spike Mobile'` blocks never render, whatever the configuration.

## Suggested fix

Use `NEXT_PUBLIC_PROVIDER_NAME` if the blocks are meant to show (a behaviour change; review first).

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).
