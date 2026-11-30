# Customer practice replica

Customer practice renders the existing routes, AppShell, components, markup and styles. It has no replacement dashboard or scenario wizard. The practice-only stylesheet substitutes navy shades for the live black and charcoal palette, including dark surfaces; cream, gold and artwork retain their normal role. The shared practice indicator no longer draws a border around any app.

`/practice` opens `/?practice=ui`. The same marker follows internal navigation, so public server-rendered share pages use local fixtures too. Customer practice entries use a document navigation to install the boundary before any app code runs. Exit loads a fresh live document. Reload starts a fresh fictional session.

## Data boundary

The inline bootstrap runs before application modules. It supplies a fictional customer and RAM implementations of local/session storage, cookies and cache ports. The real stores are not read, copied, cleared or changed during practice. A legacy server-practice identity is restored before entering the new session, or on exit, outside this boundary.

Existing API client calls receive in-memory Response objects from `lib/practice/transport.ts`. No practice API endpoint, database or payment/provider request is used. The strict shared simulator never falls through to its real transport. Customer overlays supply the current creator, learning, channels, work, laundry, support and wallet contracts. Unsupported requests return a local error instead of reaching a service.

Map tiles and routing/geocoding are fictional/local; uploads, camera preview, calling, payments, Google sign-in, sharing, notifications and broadcast providers are simulated. No real media devices, accounts, notifications or financial operations are used. CSP additionally restricts connections and provider embeds. Same-origin page bundles, route payloads, fonts and static media still load normally: this is UI-only practice, not a separately packaged offline app.

Settings fixtures are generated from the existing admin defaults without a database or network connection:

```
pnpm --filter api exec tsx ../../scripts/generate-customer-practice-fixtures.mts
```

These are fictional session settings, not changes to live admin policy. No migration is required.

## Verification

```
pnpm --filter customer build
pnpm --filter customer exec playwright install chromium
pnpm --filter customer exec next start -p 3110
# In a second terminal:
pnpm --filter customer test:practice
```

`PRACTICE_URL` selects another local preview. `PLAYWRIGHT_EXECUTABLE_PATH` can select an installed Chromium binary. The smoke check walks the existing Customer sections, books and pays through the real ride controls, verifies refresh discards RAM changes, rejects escaped API/provider traffic, fails on native-storage access, verifies the live identity survives, and compares practice/live dimensions and palette tokens. Route coverage does not replace feature-specific journey checks when a feature changes.

## App conversion order

| Order | App | Source | Conversion |
| --- | --- | --- | --- |
| 1 | Customer | apps/customer | Existing UI with RAM simulation |
| 2 | Rider | apps/rider | Pending |
| 3 | Merchant | apps/merchant | Pending |
| 4 | Restaurant | apps/restaurant | Pending |
| 5 | Partner | apps/partner | Pending |
| 6 | Gas | apps/gas | Pending |
| 7 | Pharmacy | apps/pharmacy | Pending |
| 8 | Work | apps/work | Pending |
| 9 | Learn | apps/learn | Pending |
| 10 | TV | apps/tv | Pending |
| 11 | Sales | apps/sales | Pending |
| 12 | Taxibee | apps/taxibee | Pending |
| 13 | Admin | apps/admin | Pending |

Other app directories: `customer-mobile` packages Customer for mobile, `web` is the public website, `preview-hub` lists previews, `financial-model` is a planning tool, and `api` is the backend. Their source should be inspected when their turn is reached to determine which user journeys require practice.
