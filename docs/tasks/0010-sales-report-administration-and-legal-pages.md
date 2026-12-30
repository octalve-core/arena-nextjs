# 0010: Sales report, Administration, and the legal pages

- **Period / Focus:** 2026-12-30
- **Status:** In progress. Paused on 2026-12-30 at the owner's request
- **Assignee:** Claude (with the project owner). Written so that another AI or developer can take over from this file alone

> **Taking over?** Read sections 2 and 3, then start at step 1 of section 5.

---

## 1. Objective

On 2026-12-30 the owner asked for two open issues to be built:

- **[ISS-0073](../issues/ISS-0073-the-sales-report-and-administration-screens-do-nothing.md):** make the Sales report and Administration screens work, and put them back in the agent's menu.
- **[ISS-0087](../issues/ISS-0087-there-are-no-terms-and-no-privacy-policy-to-read.md):** write the terms and the privacy policy, give each a page, and link both from sign-up and sign-in.

## 2. Where things stand

| Part                                                                                                                             | State                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Staff roles, staff API, sales report API                                                                                         | Done and tested. The staff list and the report were also called once in the running app |
| Screens: Sales report, Administration, Funding approvals, an employee's dashboard; the menu; role checks in the existing screens | Written. Never looked at in a browser, and no test of their own                         |
| Terms and privacy pages                                                                                                          | **Not started.** What they must say is researched, in ISS-0087                          |
| Tests and walkthrough files that describe the old screens                                                                        | Not changed yet (step 3)                                                                |
| Documents                                                                                                                        | ADR 0017, both issues and this file are written. The rest is step 5                     |
| Git                                                                                                                              | Committed on this branch. `git status -sb` shows whether it is pushed                   |

Checks on 2026-12-30, on the code as it is now:

| Check                                                             | Result                                      |
| ----------------------------------------------------------------- | ------------------------------------------- |
| `pnpm typecheck`                                                  | Clean                                       |
| `pnpm lint`                                                       | 0 errors, 59 warnings (61 before)           |
| `pnpm format:check`                                               | Clean                                       |
| Unit tests                                                        | 610 passed                                  |
| Integration tests                                                 | 570 passed                                  |
| PostgreSQL tests                                                  | 309 passed                                  |
| `prisma migrate diff`                                             | No difference between migrations and schema |
| Browser tests, production build, `pnpm audit --prod`, walkthrough | **Not run**                                 |

## 3. Before you touch anything

- **Where the work is:** the branch `feat/legal-reports-administration`, started from `dev` at `1a731b1`. On the owner's computer it is checked out in `administration-arena-nextjs`, a git worktree beside `arena-nextjs`.
- **Keep the folder's name.** `tests/unit/dev-inbox.test.ts` needs it to end in `arena-nextjs`.
- **Do not edit `../arena-nextjs`.** Another session has uncommitted work there on `fix/tiles-delete-budpay`. Six files are changed on both branches, so expect merge conflicts: `src/client/agent/{dashboard,administration/index,users/index,users/profile/[id],wallets/index}.tsx` and `src/client/components/Transactions/index.tsx`. That branch also uses the numbers ISS-0094 and ISS-0095: the next new issue is ISS-0096.
- **Do not run** `pnpm e2e:full`, `scripts/e2e-database.mjs`, `pnpm db:up` or `pnpm db:down` here. They act on the container `arena-postgres`, which that session is using; `e2e:full` also deletes and recreates its test database. Use the commands in section 6.
- **Do not commit or push** unless the owner asks.
- **Do not invent business facts** in the legal texts (section 5, step 2).
- `AGENTS.md` applies: read the guide in `node_modules/next/dist/docs/` before writing Next.js code. Here that means `sitemap.ts` and `robots.ts`.

## 4. What was built

The rules are in [ADR 0017](../adr/0017-what-staff-may-do-is-one-shared-table-and-anything-else-is-refused.md); read it before changing any of this.

| What                                | Where                                                                                                                                                           |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The role table                      | `src/shared/staff.ts`: `mayCall`, `mayOpen` and `mayDo` are used by the server and the screens                                                                  |
| Enforcement                         | `src/server/middleware/staff-access.ts`, called by `UserAuth` in `auth.ts`                                                                                      |
| Database                            | `prisma/migrations/20261230100000_user_staff_role/`                                                                                                             |
| Staff API                           | `src/server/modules/staff/`: `GET` and `POST /staff`, `PUT /staff/:id/role`, `PUT /staff/:id/access`                                                            |
| Sales report API                    | `GET /transactions/sales-report` in `src/server/modules/transactions/`; its dates are in `src/server/lib/date-range.ts` (Nigerian time)                         |
| Who did what                        | `src/server/services/activity-log.ts`. Settling a transaction and approving a funding are now recorded                                                          |
| Screens                             | `src/client/agent/{administration,reports}/`, `src/client/agent/wallets/approvals.tsx`, `src/client/components/Staff/`, `src/client/components/not-in-role.tsx` |
| Pages that signed-in people see too | `FOR_EVERYONE` in `src/client/shell/pageName.ts` already names `terms` and `privacy`                                                                            |
| Tests                               | `tests/integration/{staff-access,staff-module,sales-report}.test.ts`, and additions to the contract, schema and date tests                                      |

Existing behaviour that changed on purpose: a disabled staff account cannot sign in; nobody can reset another staff member's account through "manage users"; a customer's message to the admin reaches administrators and customer support only; a bonus for everybody skips employees.

## 5. What to do next, in this order

**Step 1. Look at the new screens in a browser** (section 6 starts the app). Open `/dashboard`, `/reports`, `/administration`, `/administration/admins`, `/administration/employees` and `/wallets/approvals` at phone, tablet and desktop width, as an administrator and as each of the three roles. The seed makes one administrator and no employees, so create them on the Administration screen: the activation code then appears in the in-app inbox ([ADR 0011](../adr/0011-dev-tools-are-gated-fail-closed-and-mail-goes-to-an-in-app-inbox.md)), and that flow is tried as well.
_Done when_ each role sees only its own menu and buttons, and nothing on its pages answers "Your role does not include this action".

**Step 2. The legal pages.** Read [ISS-0087](../issues/ISS-0087-there-are-no-terms-and-no-privacy-policy-to-read.md) first: what the law wants in them, what the app really does with data, and what only the owner knows.

1. Write `src/client/guest/terms.tsx` and `src/client/guest/privacy.tsx`, then run `pnpm gen:pages`. The addresses are `/terms` and `/privacy`.
2. Several brands share this code. Take the name and contacts from `NEXT_PUBLIC_AGENT_NAME`, `_EMAIL`, `_TELEPHONE` and `_ADDRESS`, and leave out what is not set. If a registered name needs its own variable, document it in `.env.example` (`tests/unit/env-names.test.ts` checks) and add a `warn` to `src/server/lib/preflight.ts`.
3. Link the words "terms and conditions" and "privacy policy" in `src/client/guest/register.tsx` (the `accept-terms` label) and `src/client/guest/login.tsx`. Open them in a new tab, or a half-filled form is lost.
4. Link both from the footers: `src/client/guest/home-three/index.tsx` (the DataArena landing page), `home-four`, `home-five` (plain text there today), `src/client/components/Footer.tsx` and `src/client/components/home-footer/home-footer.tsx`. Add both addresses to `src/app/sitemap.ts` and `src/app/robots.ts`.

The landing page's footer has a support e-mail and telephone typed into it. Ask the owner whether those are the contacts for the legal texts; do not assume it.
_Done when_ both pages open signed out and signed in, from every link above, and the texts say nothing that ISS-0087 does not support.

**Step 3. Change the tests that describe the old state.**

- `tests/unit/navigation.test.ts`, "leaves out the screens that only show made-up data (ISS-0073)". It passes today only because it reads `tests/walkthrough/coverage.json`, which is generated and out of date. Run `pnpm walkthrough:matrix`, watch it fail, and turn it around: both screens must be in the menu.
- `tests/walkthrough/not-demonstrable.json`: remove the four entries for `/administration`, `/administration/admins`, `/administration/employees` and `/reports`.
- `tests/walkthrough/findings-ledger.json`: WT-044 is the missing legal texts; mark it fixed when step 2 is done.
- `/wallets/approvals`, the two legal pages and the five new API routes each need a chapter in `tests/walkthrough/flows/chapters.ts` or a reason in `not-demonstrable.json`. The other branch changes `chapters.ts` too, so keep that edit small.

**Step 4. Add the missing tests.** Unit: every page named in `src/shared/staff.ts` is in the page registry; `folderFor` and `mayOpen`. Browser: the legal pages in `e2e/walkthrough.spec.ts`; Administration, the three roles and the report in a new file, since the other branch is changing `e2e/authenticated.spec.ts`.

**Step 5. Finish the documents.** The counts in `docs/HANDOVER.md`; `docs/LAUNCH.md` (the owner approves the legal texts and the role limits); `docs/DEPLOYMENT.md` and `.env.example` if a variable was added; `pnpm docs:gen`; then set ISS-0073 and ISS-0087 to Fixed, here and in `docs/issues/README.md`, and remove the "work in progress" line from `docs/HANDOVER.md`.

**Step 6. Run everything CI runs** (`.github/workflows/`), with the commands in section 6: audit, typecheck, lint, format, unit, integration, PostgreSQL, the migration difference, and the browser tests on a production build.

**Step 7. Tell the owner** what section 7 lists.

## 6. Commands that are safe here

The machine is shared and busy. With the normal timeouts tests fail at random (14 did before any change), so keep the longer ones. The first half of the integration tests took about 4 minutes.

```bash
# Run all of these from the folder named in section 3.

# A throwaway PostgreSQL in memory. `docker stop arena-administration-pg` removes it and everything in it.
docker run -d --rm --name arena-administration-pg -p 127.0.0.1:5447:5432 \
  -e POSTGRES_USER=arena -e POSTGRES_PASSWORD=arena -e POSTGRES_DB=arena \
  --tmpfs /var/lib/postgresql postgres:18 \
  -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=200

PG=postgresql://arena:arena@127.0.0.1:5447
SLOW="--testTimeout=90000 --hookTimeout=120000"

# Unit tests: the two halves can run at the same time.
pnpm vitest run --shard=1/2 --maxWorkers=3 $SLOW
pnpm vitest run --shard=2/2 --maxWorkers=3 $SLOW

# These three can too, because each has its own database. The run creates and migrates it; the name must end in _test.
TEST_DATABASE_URL=$PG/a_test pnpm vitest run --config vitest.integration.config.ts --shard=1/2 $SLOW
TEST_DATABASE_URL=$PG/b_test pnpm vitest run --config vitest.integration.config.ts --shard=2/2 $SLOW
TEST_DATABASE_URL=$PG/p_test pnpm vitest run --config vitest.postgres.config.ts $SLOW

# A database for the browser, with one customer and one administrator (password in scripts/seed-dev.ts).
docker exec arena-administration-pg createdb -U arena arena_e2e
DATABASE_URL=$PG/arena_e2e pnpm db:migrate
DATABASE_URL=$PG/arena_e2e DATABASE_URL_POOLED= pnpm seed

# The app on http://localhost:3271, with the in-app e-mail inbox. Check first that the port is free: this must print
# nothing. (The other session had a server on 3177 on 2026-12-30, and it answers with the old code.)
ss -ltn | grep :3271
APP_ENV=development MAIL_TRANSPORT=inbox DATABASE_URL=$PG/arena_e2e DATABASE_URL_POOLED= \
  ACCESS_TOKEN_SECRET=$(openssl rand -hex 32) NEXT_PUBLIC_AGENT_NAME=DataArena pnpm exec next dev -p 3271

# The browser tests on a production build. This one has not been tried yet.
PW_PROD=1 PW_PORT=3272 E2E_DATABASE_URL=$PG/arena_e2e pnpm exec playwright test
```

Two things that cost time already: in integration tests a token needs an `expAt`, or the first request renews it and the old one stops working; and white text on a light tile fails a contrast test the other branch adds (`tests/unit/tile-colours.test.ts`), so reuse the colours in `src/client/components/Staff/tiles.tsx`.

## 7. What the owner has to hear at the end

- The legal texts are a draft until they or a lawyer approve them, and which facts are missing (the list in ISS-0087).
- What each staff role may do is our proposal (the table in ADR 0017).
- Settling a transaction and approving a funding now record who did it.
- The activity log's copy of a deleted customer still contains the BVN. We left it, because it may be wanted for fraud checks: the owner decides.
- What the server sends customer support about a transaction still includes the profit; the screens leave it out.
- There is a migration to run at the next deploy (`20261230100000_user_staff_role`).
- The branch overlaps with `fix/tiles-delete-budpay`.

## 8. Done when

- [x] The staff and sales report API works and is tested, and every route is tried as every role
- [x] An employee is refused every route not listed for their role
- [ ] The new screens have been looked at in a browser, as an administrator and as each role
- [ ] `/terms` and `/privacy` exist and are linked from sign-up, sign-in and the footers
- [ ] No test or walkthrough file says the screens are hidden or placeholders
- [ ] The new screens and the legal pages have browser tests
- [ ] Every check in step 6 passes
- [ ] ISS-0073 and ISS-0087 are set to Fixed, and the owner has the list in section 7
