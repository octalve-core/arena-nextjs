# 0003: Port the frontend

- **Period / Focus:** 2026-11-14
- **Status:** Done
- **Assignee:** Claude (with the project owner)

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

CRA → Next.js without rewriting 35k lines.

## 2. What was done and how it was checked

- `react-router-dom` → compatibility layer; asset imports → `/Assets/...` URLs; dynamic `require()` → generated page registry; `REACT_APP_*` → `NEXT_PUBLIC_*`.
- Typed with a TypeScript-compiler codemod (`: any` on destructured props, `useState<any>`, optional params) rather than inventing wrong types.
- 1188 type errors → 0; real legacy defects surfaced and logged ([issues/](../issues/README.md)).

## 3. Done when

- [x] 83 pages registered
- [x] `tsc` clean
- [x] Browser walkthrough renders every portal and agent page
