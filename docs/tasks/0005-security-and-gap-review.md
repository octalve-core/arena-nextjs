# 0005: Security and gap review

- **Period / Focus:** 2026-11-15
- **Status:** Done
- **Assignee:** Claude (with the project owner)

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

Identify gaps and fix them.

## 2. What was done and how it was checked

- `pnpm audit --prod` flagged nodemailer, cloudinary, uuid, axios, joi → upgraded/overridden → clean; unused packages removed.
- API hardening: body-size limits (413), upload temp-file cleanup, trusted-proxy client IP, DB timeout, production secret guard, health endpoint.
- Pages: security headers, robots/sitemap, favicon fallback, zoom enabled, unpinned global third-party script removed.
- ESLint config added (0 errors).

## 3. Done when

- [x] 33 unit tests
- [x] Audit clean
- [x] Items that remain are in [open-items.md](../open-items.md)
