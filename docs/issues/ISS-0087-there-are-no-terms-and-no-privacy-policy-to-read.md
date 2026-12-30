# ISS-0087 — there are no terms and no privacy policy to read

Severity: Medium · Status: Fixed (the texts are a draft until the owner or a lawyer approves them)
Affects: `/register`, `/login`
Where: `src/client/guest/register.tsx`, `src/client/guest/login.tsx`

## What is wrong

Both pages say "By continuing you accept our standard terms and conditions and our privacy policy", and signing up needs a tick for it. Neither text exists in the app, so there is nothing to read or link to. The legacy app is the same.

## Fix

On 2026-12-30 the owner asked for the texts to be written here instead of waiting for them. `/terms` and `/privacy` (`src/client/guest/`) are linked from sign-up, sign-in and the footers. Each says at the top that it is a draft awaiting approval: remove that line in `src/client/components/legal-page.tsx` once it is approved. The app stores BVNs, so approval belongs before launch.

Two things the texts commit the business to, which the owner should confirm: customers are told about an important change to the terms before it applies, and about a breach that puts them at high risk without delay.

## What the texts must contain

Read in the two primary texts on 2026-12-30: the [Nigeria Data Protection Act 2023](https://www.dataguidance.com/sites/default/files/data_protection_act_2023.pdf) (NDPA) and the Commission's [implementation directive of 2025](https://ndpc.gov.ng/wp-content/uploads/2025/07/NDP-ACT-GAID-2025-MARCH-20TH.pdf) (GAID).

| The privacy policy must say                                                                                 | Source                                 |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Who holds the data, their place of business, and how to reach them                                          | NDPA s. 27(1)(a)                       |
| Which data, for what purpose, by what means, and the lawful basis for each                                  | s. 27(1)(b); GAID art. 27(3)           |
| Who else receives it, and why                                                                               | s. 27(1)(c); GAID art. 27(3)           |
| The person's rights (Part VI: access, correction, deletion, restriction, objection, portability...)         | s. 27(1)(d), ss. 34 to 38              |
| How long it is kept                                                                                         | s. 27(1)(e)                            |
| A contact who will put a problem right quickly, and the right to complain to the Data Protection Commission | s. 27(1)(f), s. 46(1); GAID art. 27(3) |
| Whether decisions are made automatically                                                                    | s. 27(1)(g)                            |

It must be clear, concise and easy to find (s. 27(3)). Also relevant:

- **Breaches:** the Commission is told within 72 hours; the people concerned at once when the risk to them is high (s. 40(2), (3)).
- **Children:** consent has to come from a parent or guardian (s. 31). Sign-up asks for a date of birth and nothing checks an age.
- **Homepage notices:** privacy and cookie notices belong on the homepage (GAID art. 7(l)). Necessary cookies need no tick box (art. 19). The app sets no cookies and has no trackers, so whether it needs a cookie notice is a question for the lawyer.

For the terms, sections 127 to 129 of the Federal Competition and Consumer Protection Act 2018 deal with unfair, unannounced and prohibited terms. We read only [commentary on it](https://www.templars-law.com/app/uploads/2025/06/The-Legality-of-No-Refund-Policies-Under-Nigerian-Consumer-Protection-Law_v3.pdf), not the Act. A blanket "no refunds", or "we are never liable", is likely to fail.

**Not settled, for the lawyer:** whether a business like this may keep BVNs at all. The Central Bank's rules limit access to the BVN database; we did not find what they say about a merchant storing one.

## What the app really does with personal data

Checked in the code on 2026-12-30. The policy must not say anything else.

| Data                                                | What happens to it                                                                                                                                             | Where to check                                                                                |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Names, e-mail, telephone, BVN, password at sign-up  | Stored. The password as a bcrypt hash; the BVN as it was typed, not encrypted by the app                                                                       | `RegisterUser` in `src/server/modules/user/user.controller.ts`                                |
| Date of birth at sign-up                            | Sent to Monnify with the name, telephone and BVN for the match, in production only. Not stored                                                                 | same function, `bvn-details-match`                                                            |
| BVN afterwards                                      | Goes to Monnify only, for the person's own bank account number there                                                                                           | same file, search `bvn`                                                                       |
| Request to become a reseller                        | Business name and state of residence. The columns for a NIN and a date of birth exist, but nothing fills them                                                  | `src/server/modules/upgrade/upgrade.controller.ts`                                            |
| Airtime to cash                                     | Bank name, account number and account name                                                                                                                     | model `AirtimeConverter` in `prisma/schema.prisma`                                            |
| Device details and IP address                       | Stored with activities, transactions and wallet movements                                                                                                      | `deviceInfo` in `src/server/middleware/auth.ts`                                               |
| The telephone, meter or smartcard number bought for | Stored with the transaction and sent to the supplier that delivers it                                                                                          | `src/server/modules/{airtime,data,cables,electricity}/`                                       |
| Profile picture                                     | Kept at Cloudinary                                                                                                                                             | `src/server/modules/file/file.routes.ts`                                                      |
| E-mails                                             | Sent through Gmail                                                                                                                                             | `src/server/lib/mailer.ts`                                                                    |
| Payment cards                                       | Typed into the payment provider's own window. Nothing in the app writes a card number; an old `cards` table can only be listed and emptied                     | `src/server/modules/wallet/wallet.controller.ts`                                              |
| In the browser                                      | The sign-in token (localStorage) and unfinished purchase attempts (sessionStorage). Sign-out after 10 idle minutes                                             | `AuthReducer.ts`, `purchase-attempt.ts`, `Sidebar.tsx`                                        |
| A deleted account                                   | The account and wallet go; transactions stay without a name. The activity log keeps a copy of the account without password or code: **the BVN is still in it** | `src/server/modules/user/user.controller.ts` (search `snapshotOf`)                            |
| Who at the company sees it                          | Administrators see all of it; employees what their role needs                                                                                                  | [ADR 0017](../adr/0017-what-staff-may-do-is-one-shared-table-and-anything-else-is-refused.md) |

For the terms: a refused purchase is refunded. One the supplier did not answer stays pending and charged until it is settled ([ADR 0016](../adr/0016-a-purchase-is-recorded-before-the-provider-is-asked.md)). A suspended customer can still sign in and read. "Withdraw" on the wallet page does nothing, so do not promise withdrawals.

## What only the owner can supply

Leave these out until they are known. **Do not make them up.**

- The registered business name, its RC number and its address
- The contact for privacy questions, and the data protection officer if there is one
- How long each kind of data is kept
- Refund and dispute time limits, fees, and any limits on amounts
- Whether the copy of a deleted account should keep the BVN
- Whether money in a wallet can be paid back out (the texts promise nothing)
- Whether card records were brought over from the old app (the `cards` table): if so, delete them

## How it was found

The full walkthrough of 2026-12-24 and the check of every page at three widths that followed it.
