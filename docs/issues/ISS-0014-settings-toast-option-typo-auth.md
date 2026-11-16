# ISS-0014 — Settings toasts pass `{ auth: 10000 }` instead of `autoClose`

Severity: Low · Status: Fixed
Affects: profile settings (client)
Where: `src/client/components/Settings.tsx:54` and `:60`

## What is wrong

`auth` is not a toast option.

## Behaviour

The toasts use the default auto-close time instead of 10 s.

## Fix

`{ autoClose: 10000 }`; the `as any` casts that hid the typo are gone, so the compiler would catch it.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).
