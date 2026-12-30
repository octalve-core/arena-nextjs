# 0010: Sales report, Administration, and the legal pages

- **Period / Focus:** 2026-12-30
- **Status:** Built, tried in a browser and tested. Waiting for the owner to approve the legal texts and the role limits
- **Assignee:** Claude (with the project owner)

---

## 1. Objective

On 2026-12-30 the owner asked for two open issues to be built:

- **[ISS-0073](../issues/ISS-0073-the-sales-report-and-administration-screens-do-nothing.md):** make the Sales report and Administration screens work, and put them back in the agent's menu.
- **[ISS-0087](../issues/ISS-0087-there-are-no-terms-and-no-privacy-policy-to-read.md):** write the terms and the privacy policy, give each a page, and link both from sign-up and sign-in.

## 2. What was built

The rules are in [ADR 0017](../adr/0017-what-staff-may-do-is-one-shared-table-and-anything-else-is-refused.md); read it before changing any of them.

| What             | Where                                                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| The role table   | `src/shared/staff.ts`, used by the server and the screens                                                             |
| Enforcement      | `src/server/middleware/staff-access.ts`                                                                               |
| Database         | `prisma/migrations/20261230100000_user_staff_role/`                                                                   |
| Staff API        | `src/server/modules/staff/`                                                                                           |
| Sales report API | `GET /transactions/sales-report`                                                                                      |
| Screens          | `src/client/agent/{administration,reports}/`, `src/client/agent/wallets/approvals.tsx`, `components/Staff/`           |
| Legal pages      | `src/client/guest/{terms,privacy}.tsx`, `src/client/components/legal-page.tsx`                                        |
| Tests            | `tests/integration/{staff-access,staff-module,sales-report}.test.ts`, `tests/unit/staff.test.ts`, `e2e/staff.spec.ts` |
| Walkthrough      | `tests/walkthrough/flows/staff.ts`                                                                                    |

Existing behaviour that changed on purpose: a disabled staff account cannot sign in; nobody can reset another staff member's account through "manage users"; a customer's message to the admin reaches administrators and customer support only; a bonus for everybody skips employees; e-mailed passwords have ten random digits instead of four ([ISS-0096](../issues/ISS-0096-emailed-passwords-had-only-four-random-digits.md)).

## 3. What the owner has to hear

- The legal texts are a draft until they or a lawyer approve them. ISS-0087 lists the facts that are missing.
- What each staff role may do is our proposal (the table in ADR 0017).
- Settling a transaction and approving a funding now record who did it.
- The activity log's copy of a deleted customer still contains the BVN. We left it, because it may be wanted for fraud checks.
- What the server sends customer support about a transaction still includes the profit; the screens leave it out.
- There is a migration to run at the next deploy (`20261230100000_user_staff_role`).
