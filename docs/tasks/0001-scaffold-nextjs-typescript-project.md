# 0001: Scaffold the Next.js + TypeScript project

- **Period / Focus:** 2026-11-14
- **Status:** Done
- **Assignee:** Claude (with the project owner)

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

A new repo `arena-nextjs` (the legacy repos untouched) with Next.js 16, TypeScript, Tailwind 3, pnpm, Prettier.

## 2. What was done and how it was checked

- Hand-scaffolded (not `create-next-app`) so the layout matches the plan: `src/app`, `src/client`, `src/server`, `src/shared`.
- Chose versions from the registry at the time (Next 16.4.6 = `latest`).
- `strict` off on purpose; porting 57k lines of JavaScript.

## 3. Done when

- [x] `pnpm install`
- [x] `tsc`, `next build` green at the end of the task
- [x] Prettier configured (tabs/double quotes, matching the legacy style)
