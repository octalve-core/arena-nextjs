# 0006: Restructure the source layout

- **Period / Focus:** 2026-11-15
- **Status:** Done
- **Assignee:** Claude (with the project owner)

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

The owner asked for the best file structure.

## 2. What was done and how it was checked

- Feature modules on the server, role folders on the client, consistent kebab-case names ([ADR 0006](../adr/0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)).
- One script moved 238 files and rewrote 547 import specifiers; verified by `tsc`, tests, build, e2e.

## 3. Done when

- [x] `tsc` clean
- [x] Docs generators updated; `pageRegistry` test updated
