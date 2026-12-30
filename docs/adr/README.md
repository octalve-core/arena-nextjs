# Decisions (ADRs): Data Arena

One short file per decision that someone might later **reverse by mistake**, or that **cost real effort to learn**. Not every change gets one.

## Rules

- Template: [`template.md`](template.md). Files are `NNNN-kebab-title.md`, numbered in the order written.
- **Never edit an accepted ADR's decision.** To change it, write a new ADR that supersedes it and change the old status to `Superseded`. Only status lines, typos and broken links may be edited.
- `Accepted` = directed or approved by the project owner. `Proposed` = made during implementation and awaiting owner review.
- Keep it to about half a page. Every ADR names how it is **enforced** (a test, a type error, a lint rule, CI), not just prose.

## Index

| #                                                                                           | Decision                                                                           | Status   |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------- |
| [0001](0001-one-nextjs-app-serves-the-frontend-and-the-api.md)                              | One Next.js app serves the frontend and the API                                    | Accepted |
| [0002](0002-express-compatible-adapter-keeps-the-controllers-unchanged.md)                  | An Express-compatible adapter keeps the controllers unchanged                      | Accepted |
| [0003](0003-mongoose-6-and-express-validator-6-are-kept-for-now.md)                         | Mongoose 6 and express-validator 6 are kept for now                                | Accepted |
| [0004](0004-the-app-shell-is-client-rendered-and-lives-in-the-root-layout.md)               | The app shell is client-rendered and lives in the root layout                      | Accepted |
| [0005](0005-shared-code-lives-in-src-shared-and-imports-nothing-from-client-or-server.md)   | Shared code lives in src/shared and imports nothing from client or server          | Accepted |
| [0006](0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)      | Source layout: feature modules on the server, role folders on the client           | Accepted |
| [0007](0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)                     | Legacy bugs are preserved and marked, not silently fixed                           | Accepted |
| [0008](0008-environment-variables-next-public-with-react-app-fallback.md)                   | Environment variables: NEXT_PUBLIC_* with a REACT_APP_* fallback                   | Accepted |
| [0009](0009-pnpm-prettier-and-the-fast-feedback-loop.md)                                    | pnpm, Prettier and a fast feedback loop                                            | Accepted |
| [0010](0010-react-19-is-the-runtime.md)                                                     | React 19 is the runtime                                                            | Accepted |
| [0011](0011-dev-tools-are-gated-fail-closed-and-mail-goes-to-an-in-app-inbox.md)            | Dev tools are gated fail-closed, and dev mail goes to an in-app inbox              | Proposed |
| [0012](0012-first-run-setup-wizard-creates-the-first-agent.md)                              | A first-run setup wizard creates the site's first agent                            | Proposed |
| [0013](0013-branches-dev-main-prod-promote-one-way.md)                                      | Branches: dev, main and prod, promoted one way                                     | Accepted |
| [0014](0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md)              | The money flows stay on MongoDB and gain transactions; Postgres is not adopted now | Accepted |
| [0015](0015-the-data-moves-from-mongodb-to-postgresql-in-stages-behind-the-repositories.md) | The data moves from MongoDB to PostgreSQL, in stages, behind the repositories      | Accepted |
| [0016](0016-a-purchase-is-recorded-before-the-provider-is-asked.md)                         | A purchase is recorded before the provider is asked, and no answer means pending   | Proposed |
| [0017](0017-what-staff-may-do-is-one-shared-table-and-anything-else-is-refused.md)          | What staff may do is one shared table, and anything not in it is refused           | Proposed |
