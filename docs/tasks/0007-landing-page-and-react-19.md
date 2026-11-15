# 0007: Landing page and React 19

- **Period / Focus:** 2026-11-15
- **Status:** Done
- **Assignee:** Claude (with the project owner)

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

A real landing page at `/`, and the crashes the walkthrough found after login.

## 2. What was done and how it was checked

- `/` is server-rendered (DataArena/Spike deployments); the client app is hosted in the root layout ([ADR 0004](../adr/0004-the-app-shell-is-client-rendered-and-lives-in-the-root-layout.md)).
- Root causes of the post-login crash: `react-toastify@9` + React 19 (`defaultProps` ignored) and a React-owned preloader node removed by hand. Fixed by React 19 + `react-toastify@11` + hiding the node with CSS ([ADR 0010](../adr/0010-react-19-is-the-runtime.md)).
- Public pages bounced to `/` when signed out ([ISS-0017](../issues/ISS-0017-signed-out-public-pages-redirected-home.md)).

## 3. Done when

- [x] UI login for a portal user and an agent, tours of 15 + 10 pages, zero uncaught exceptions
- [x] SSR landing HTML contains the title, description and content
