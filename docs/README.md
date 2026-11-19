# Documentation

| Read                                                  | For                                                                              |
| ----------------------------------------------------- | -------------------------------------------------------------------------------- |
| [HANDOVER.md](HANDOVER.md)                            | Status, architecture, how to work, conventions (start here)                      |
| [DEPLOYMENT.md](DEPLOYMENT.md)                        | Environment, build/run, cutover from the legacy deployments, proxy/IP notes      |
| [LAUNCH.md](LAUNCH.md)                                | Going live: owner decisions, accounts and keys, smoke test, monitoring, rollback |
| [open-items.md](open-items.md)                        | What is not done or not verified                                                 |
| [legacy-repos.md](legacy-repos.md)                    | Where every legacy file went; intentional behaviour differences                  |
| [postgres-migration.md](postgres-migration.md)        | The plan and stages for moving the data from MongoDB to PostgreSQL               |
| [adr/](adr/README.md)                                 | Architecture decisions and their enforcement                                     |
| [issues/](issues/README.md)                           | Known defects (mostly inherited) and deviations                                  |
| [functions/](functions/index.md)                      | **API reference** (generated from the routes)                                    |
| [pages/](pages/index.md)                              | **URL → page map** (generated from the page registry)                            |
| [components/](components/index.md)                    | **Client inventory** (generated)                                                 |
| [tasks/](tasks/README.md)                             | One record per slice of work                                                     |
| [development-history/](development-history/README.md) | Session log and phase records                                                    |

`functions/`, `pages/` and `components/` are generated: run `pnpm docs:gen` after changing routes, pages or folders. Everything else is hand-written.
