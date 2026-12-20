# Customer Ride / Boda launch audit

Audit baseline: `9797c344bb9ffbaea69d19789e5617b123428d0f`. Main advanced during validation; this branch is rebased onto `2278b5c947ef6c966b60a53013a98ca75ee50ef3`.
Scope: Customer Boda and shared ride entry. This is not a complete Car or Taxipress audit.

## Changes

- Ride emergency holds are explicitly simulated in UI Practice and legacy Practice. Completion rechecks the runtime mode; Practice never opens a device dialler. Pointer cancellation/leave/release, key release, element/window blur, visibility changes and unmount cancel unfinished holds. Live mode retains its existing hold and the ambulance card retains its immediate telephone link. The ambulance Practice card is also simulated.
- Practice bookings store Boda/Car service identity. Fixed-price and negotiated Boda clear previous Car identity and remain Boda in matching, checkout, status and recent history. Car details use the stored service/category. Trip-detail caches are scoped to order and assigned rider, including when Practice reuses its order ID.
- Quote and booking use `engineBodaFare` for the full route, demand/time/configuration inputs and stop fees. Persisted breakdowns include the actual route and stop fee lines. Agreed-fare adjustments remain consistent after offers, raises and accepted counters, updated with the monetary fields in the same SQL statement. Missing breakdown columns remain supported.
- The Boda confirmation sheet fetches the route's server quote including stops, refreshes it on submission, and requires another tap when the fare changes. `expectedFare` rejects a pricing race before creating an order. Ride home auto-booking pauses if its displayed fare differs from the confirmation quote. Rounding notes come from the server breakdown.
- Corrected the stale UGX 4,200 rounding assertion to UGX 4,500. Admin rounding defaults and configuration are unchanged; threshold, minimum and rounding-disabled cases are covered.

No migrations, production configuration changes, real rides, live payments, real trip links, merges or deployments.

## Local validation

From the repository root, using pinned pnpm 9.15.0 and Node 24.22.3:

```sh
pnpm --filter api exec tsx --test src/orders/ride-extras.test.ts src/orders/ride-extras.integration.test.ts src/orders/ride-extras.fallback.test.ts src/orders/fare.test.ts src/orders/ride-prepay.integration.test.ts src/orders/one-active-ride.integration.test.ts src/practice/runtime.test.ts ../customer/lib/ride-home.test.ts ../customer/lib/ride-search-cancel.test.ts
pnpm --filter api exec tsx --test src/orders/applicants.integration.test.ts src/orders/ride-arrival.test.ts src/passengers/*.test.ts
pnpm --filter api exec tsx --test src/payments/pending-timeout.integration.test.ts src/payments/late-payment.integration.test.ts
pnpm --filter api exec tsc --noEmit
pnpm --filter customer build
pnpm --filter customer exec node scripts/ride-emergency-smoke.mjs
pnpm --filter customer exec node scripts/ride-details-smoke.mjs
```

The three fixture suites pass **71/71**, **15/15**, and **16/16** checks respectively, with no skips. API type check and customer production build pass. Payment tests use local databases and mocked provider responses.

The emergency component browser test uses a mock dialler and a non-telephone sentinel (`MOCK_ONLY`), including live behavior. It covers completed and interrupted touch/Enter/Space holds, keyboard repeat, unmount, Practice starting during a hold, and live/simulated ambulance links. The trip-details browser test covers same-ID Car-to-Boda cache invalidation and late results from the previous rider.

Start the built app on local port 3110, then run:

```sh
pnpm --filter customer exec next start --hostname 127.0.0.1 -p 3110
# In a separate terminal:
pnpm --filter customer exec node scripts/ride-boda-smoke.mjs
PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/chromium pnpm --filter customer test:practice
```

The existing broad `test:practice` smoke also passed on the pre-rebase build (ride/payment, route isolation, RAM reset and live-session preservation). Focused browser checks and the production build were rerun after integration with refreshed main.

The Boda browser fixture explicitly seeds a fictional Work detour at `0.078, 32.464` to exercise **UGX 3,000 → UGX 5,000 → Payment UGX 5,000**, followed by mock funding and Boda status. It rejects all external/API network requests. Different route coordinates can yield different fares. The focused Boda smoke also opens the selected ambulance-category card and verifies its Practice action has no telephone link. These browser checks and the frontend fare suite are registered in CI.

Branch pushes automatically deploy Cloudflare previews in this repository. The audit commit uses GitHub Actions `[skip ci]` to honor the no-deployment instruction. Automated CI is intentionally skipped; the results above are local checks, not remote CI results.

Targeted ESLint is not clean at baseline: the four inspected ride component files report **33 errors and one warning**, with identical per-file/rule counts before and after this pass. `HoldToCall.tsx` is lint-clean. This existing lint debt is separate from the passing type checks and build.

## Open PR overlap reviewed

- #67: old Car demo work overlaps `practice-runtime.ts` and `RideModal.tsx`.
- #309: shared Practice database work is separate from the browser-only simulation changed here.
- #623: financial hardening includes payments/Taxipress; no overlapping implementation was copied.
- Other open PRs were listed before changes. No PR was merged.

## Remaining Android release gate

No Android device bridge or SDK is installed in this cloud environment. **No test Android build/device run is claimed.** Test a build containing the eventual reviewed commit, using fixtures and mock rails only:

| Scenario | Required device evidence |
| --- | --- |
| Emergency controls | Practice never launches a dialler; live behavior uses an intercepted/mock dialler. Verify touch, Enter/Space and interrupted/background holds. Never call an emergency number. |
| Stale pickup | Recover a stale/denied pickup and deliberately confirm the refreshed pin. |
| Route swap | Swap pickup/destination; refresh fare and stop route before booking. |
| Quote expiry/refresh | Change/expire pricing between quote and confirmation; show the new amount and require reconfirmation. |
| Cancellation | Cancel before matching and after matching; verify displayed fees/refund state and no orphan active ride. |
| Payment rejection/interruption | Reject or interrupt mock mobile money/card/wallet payment, background/reopen the app, and verify no paid/unpaid ambiguity or duplicate charge. |
| Identity and trip status | Run fixed Boda, countered Boda, Car, then Boda back to back; inspect payment, matched vehicle, stages, completion and history. |
| Contact/sharing roles | Verify customer, assigned rider and unrelated-user boundaries; inspect only fixture links and confirm private phone fields stay out of public profiles. |

Transport is a physical service under [Google Play's payments policy](https://support.google.com/googleplay/android-developer/answer/9858738?hl=en). This change does not introduce Play Billing for rides. The Android release gate remains open until the device evidence above is recorded.
