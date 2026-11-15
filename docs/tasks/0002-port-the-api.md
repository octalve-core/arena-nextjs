# 0002: Port the API

- **Period / Focus:** 2026-11-14
- **Status:** Done
- **Assignee:** Claude (with the project owner)

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

Run the Express routers/controllers unchanged inside a Next.js route handler.

## 2. What was done and how it was checked

- Measured what controllers use of Express (`req.body/query/params/header/files/user/ip`, `res.status().json()/set()`), then built `src/server/http/` ([ADR 0002](../adr/0002-express-compatible-adapter-keeps-the-controllers-unchanged.md)).
- Mongoose 6 kept ([ADR 0003](../adr/0003-mongoose-6-and-express-validator-6-are-kept-for-now.md)).
- Codemod for imports, router, typed handler params and hot-reload-safe `mongoose.models.X || model()`.

## 3. Done when

- [x] 18 mounts, 132 route/method pairs reachable under `/api/v1`
- [x] Unit tests for router, response, dispatcher, validation shape, CORS, 401/403, rate limiting
