# Local verification commands

Baseline and environment are recorded in the parent report. All commands below run in the isolated audit worktree. Integration suites use disposable databases. Exit status was zero for each completed verification run.

From repository root:

```powershell
pnpm --filter api... install --frozen-lockfile --ignore-scripts
```

From `apps/api`:

```powershell
pnpm exec tsx --test src/orders/checkout.integration.test.ts src/orders/bundle-payment.integration.test.ts src/orders/expiry.integration.test.ts src/orders/unpaid-release.integration.test.ts src/orders/applicants.integration.test.ts src/orders/visibility.test.ts src/orders/order-photos.test.ts src/settings/modules.integration.test.ts
```

Observed terminal summary: **55 tests, 55 pass, 0 fail, 0 skipped, duration 25058.2938 ms**. This first run was observed in the tool output; a raw transcript was not saved. It is not reconstructed here as a verbatim log.

```powershell
pnpm exec tsx --test src/merchants/service.test.ts src/merchants/list-purchases.test.ts src/merchants/finance.integration.test.ts src/orders/time-fees.test.ts
```

Observed: **11 tests, 11 pass, 0 fail, 0 skipped**. See [captured output](merchant-and-time-fees-tests.txt).

```powershell
pnpm exec tsx audits/concierge.audit.ts
```

Observed: **nine observations**, including positive ownership/module-gate controls and reproduced lifecycle defects. See [captured JSON](local-probes.json). The runner intentionally records present behaviour and is not a passing security regression suite. It applies migrations to `file::memory:`, mounts the authenticated order router with synthetic users, invokes local Hono requests and closes the database. JWT fixtures are disposable, never production credentials.

Scope limits: mounting `orderRoutes` exercises route authentication and order logic, not all middleware in the full application or deployed edge protections. Concurrent libSQL-backed adapter observations establish a local defect; deployed D1 scheduling was not tested. Production network/payment requests were not part of the probes. The final runner cleanup uses the declared `setD1Binding(undefined)` API; that cleanup-only type correction does not affect the recorded observations.
