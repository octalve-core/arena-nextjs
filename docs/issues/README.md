# Issues

Known defects and deliberate deviations. Most are **legacy bugs carried over unchanged** from `Data-Arenna` / `Data-Arenna-Api` ([ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)); the last two were fixed during the port.

Severity is a first estimate from reading the code. Items found by static analysis have **not** been exercised against live providers or real wallets; confirm before scheduling.

| ID                                                                                      | Severity | Issue                                                                      | Status                                   |
| --------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------- | ---------------------------------------- |
| [ISS-0001](ISS-0001-transfer-fund-pin-is-not-defined.md)                                | High     | `transferFund` reads an undefined `pin`                                    | Fixed                                    |
| [ISS-0002](ISS-0002-paystack-webhook-datares-is-not-defined.md)                         | High     | Paystack webhook references an undefined `dataRes`                         | Fixed                                    |
| [ISS-0003](ISS-0003-data-transactions-date-filter-reads-find-in-its-own-initialiser.md) | Medium   | Data-transactions date filter reads `find` inside its own declaration      | Fixed                                    |
| [ISS-0004](ISS-0004-airtime-converter-uses-errarr-before-it-is-declared.md)             | Medium   | Airtime-to-cash min/max checks use `errArr` before it is declared          | Fixed                                    |
| [ISS-0005](ISS-0005-feedback-list-calls-a-missing-filtering-method.md)                  | Medium   | Feedback list calls `APIfeatures.filtering()`, which does not exist        | Fixed                                    |
| [ISS-0006](ISS-0006-feedback-create-uses-errorresponse-without-importing-it.md)         | Low      | Feedback create uses `ErrorResponse` without importing it                  | Fixed                                    |
| [ISS-0007](ISS-0007-add-number-rollback-uses-an-undefined-newconversion.md)             | Low      | Converter-number rollback uses an undefined `newConversion`                | Fixed                                    |
| [ISS-0008](ISS-0008-fund-wallet-rollback-uses-an-undefined-amount.md)                   | Low      | `fundWallet` rollback reads an undefined `amount`                          | Fixed                                    |
| [ISS-0009](ISS-0009-register-user-rollback-uses-an-undefined-monnifyaccesstoken.md)     | Low      | `RegisterUser` rollback uses an undefined `monnifyAccessToken`             | Fixed                                    |
| [ISS-0010](ISS-0010-confirm-email-is-unrouted-and-reads-an-undefined-newuser.md)        | Low      | `confirmEmail` is unrouted and reads an undefined `newUser`                | Fixed                                    |
| [ISS-0011](ISS-0011-remove-notifications-for-me-has-three-pull-keys.md)                 | Medium   | `deleteNotificationsForMe` repeats `$pull`; only the last applies          | Fixed                                    |
| [ISS-0012](ISS-0012-duplicate-object-keys-make-earlier-values-dead.md)                  | Low      | Duplicate object keys make earlier values dead                             | Fixed                                    |
| [ISS-0013](ISS-0013-reac-app-provider-name-typo.md)                                     | Low      | `REAC_APP_PROVIDER_NAME` typo disables two UI blocks                       | Fixed                                    |
| [ISS-0014](ISS-0014-settings-toast-option-typo-auth.md)                                 | Low      | Settings toasts pass `{ auth: 10000 }` instead of `autoClose`              | Fixed                                    |
| [ISS-0015](ISS-0015-webhook-signatures-are-checked-against-re-serialised-json.md)       | Medium   | Webhook signatures are computed over `JSON.stringify(parsedBody)`          | Fixed                                    |
| [ISS-0016](ISS-0016-missing-user-agent-returned-500.md)                                 | Medium   | Requests without a User-Agent returned 500                                 | Fixed in the port (deliberate deviation) |
| [ISS-0017](ISS-0017-signed-out-public-pages-redirected-home.md)                         | Medium   | Signed-out visits to public pages bounced to `/`                           | Fixed in the port (deliberate deviation) |
| [ISS-0018](ISS-0018-first-agent-cannot-be-created-bvn-required.md)                      | High     | The first agent cannot be created on an empty database                     | Fixed (setup wizard, ADR 0012)           |
| [ISS-0019](ISS-0019-guessable-placeholder-password-and-math-random-pins.md)             | Medium   | Guessable placeholder password, secrets in logs, `Math.random` PINs        | Fixed                                    |
| [ISS-0020](ISS-0020-agent-activation-fails-on-a-duplicate-wallet.md)                    | High     | Activating the first agent always failed (duplicate wallet)                | Fixed                                    |
| [ISS-0021](ISS-0021-sidebar-only-rendered-on-dashboard.md)                              | High     | The menu (sidebar) only existed on `/dashboard`                            | Fixed                                    |
| [ISS-0022](ISS-0022-paystack-webhook-lookups-never-matched.md)                          | High     | Paystack webhook lookups never matched: replayed events credited twice     | Fixed                                    |
| [ISS-0023](ISS-0023-otp-registration-setting-was-ignored.md)                            | High     | The "OTP for registration" setting was ignored                             | Fixed                                    |
| [ISS-0024](ISS-0024-webhooks-failed-open-or-were-unauthenticated.md)                    | Critical | Webhooks failed open, or were not authenticated at all                     | Fixed (Cebiz scheme to confirm)          |
| [ISS-0025](ISS-0025-wallet-balance-updates-are-read-then-write.md)                      | High     | Wallet balances are changed read-then-write: double-spend, wrong rollbacks | Partly fixed (airtime purchase)          |

New issue: copy [`template.md`](template.md).
