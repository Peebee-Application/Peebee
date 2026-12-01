# Concierge: individual-module audit

**Remediation update, 2026-11-30:** all six findings have code changes and local regression coverage on `codex/concierge-remediation`. See the [remediation and retest record](remediation.md) for current disposition, policy, scope and release gates. The audit below remains the historical baseline; its open-finding descriptions are not the current implementation status.

Date: **2026-11-30, Africa/Kampala**. Baseline: **`376935b1b66f29a6afcfc4dea3c110bd712fefda`** (`origin/main` at audit start). Branch: `codex/concierge-audit`. Source references below are repository-relative and refer to that baseline, unless they point to audit artifacts added here.

## Verdict and scope

**Concierge can be presented as a focused shopping service on Peebee's shared platform, but this review does not clear it for a standalone launch.** The existing lifecycle is substantial; local probes reproduce money/state defects that a separate frontend would inherit. Fix those before investing in extraction. Production settings, real provider transactions and the authenticated visual journey remain unverified.

Concierge means the original service described in `PROJECT.md:11`: a customer gives a shopping list to a rider, who buys and delivers it. Its module is **`buy.shopping`**, under **`buy`**. It is not a separate application folder. The scope includes list creation, rider matching, funding, shopping, substitution approval, delivery, handover, settlement, cancellation/recovery, settings, and the optional merchant-purchase route. Catalogue ordering, food, pharmacy, passenger rides, TaxiPress/Taxibee, learning and Hive are separate products; their shared order-engine dependencies are noted, not fully audited.

This is an initial source and local-runtime audit, with a limited live sign-in screen review. It is not a penetration test, complete accounting review, accessibility certification, or a statement that the deployed code matches this Git commit. No production orders, payments, settings or migrations were changed.

| Review stage | Status | Evidence / remaining work |
| --- | --- | --- |
| Scope, service boundary, dependency map | Complete for initial review | This report |
| Source review | Complete for listed paths | Findings and matrices below; not every shared platform path reviewed |
| Targeted local verification | Complete | 66 existing tests passed; nine recorded audit observations |
| Visual review | Partial | Two live sign-in screens captured; shopping/rider/Admin journey needs authenticated access |
| Operational / provider verification | Unverified | Live configuration, migration inventory, collection, settlement and restore evidence not obtained |
| Remediation and retest | Open | CON-001 through CON-006 |
| Release review | Not cleared | Resolve P1 findings and collect missing evidence |

Prioritized work list (proposed responsibilities, no individual assigned):

| ID | Priority | Finding | Next review responsibility |
| --- | --- | --- | --- |
| CON-001 | P1 | Concurrent legacy settlement pays twice | Order engine / payments |
| CON-002 | P1 | Approval replay increases totals and revives cancellation | Order engine |
| CON-003 | P2 | Departure bypasses pending substitution approval | Order engine / product |
| CON-004 | P2 | Same list admits multiple active orders | Order engine / customer app |
| CON-005 | P2 | Legacy shortfall closes without a complete recovery journey | Product / payments |
| CON-006 | P2 | Order ceiling and default ETA lack complete Admin controls | Settings / Admin |

## Service and dependency map

| Surface | Source / responsibility | Required for Concierge? |
| --- | --- | --- |
| Customer list entry | `apps/customer/app/shoplist/page.tsx`, `components/StandaloneBooking.tsx`, `components/home/ShoppingListModal.tsx:122` | Yes; list, destination, checkout and status |
| Customer order journey | `apps/customer/app/orders/[id]/page.tsx`, `/pay`, `/match`, shared API client | Yes; approval, payment, handover, cancellation and history |
| Rider execution | `apps/rider/app/jobs`, `apps/rider/components/ListMerchantPurchases.tsx` | Yes; list, purchases, changes, delivery, settlement |
| Staff operation | `apps/admin/app/orders`, settings for services, delivery, matching, payments, rider-wallet, monetization | Yes; support, provider eligibility and business rules |
| Shared order engine | `apps/api/src/orders/routes.ts`, `assignment.ts`, `matching.ts`, `time-fees.ts`, `expiry.ts`, `unpaid-release.ts` | Yes; reused by other services |
| Identity and money | Auth, users/riders, payments/reconciliation, customer/rider wallets, costing, offers, ledger | Yes; do not remove when hiding other product modules |
| Merchant purchase allocation | `apps/api/src/merchants/service.ts:205`, `list-purchases.ts` | Conditional; enabled for eligible newly funded shopping orders |
| Maps, uploads, communication | Destination selection, location, Cloudinary photos/voice notes, order chat, push/calls | Core capability or explicitly chosen optional capability; preserve API support |
| Background recovery | `apps/api/src/worker.ts:126`, `:131`, `:136` | Yes; expiry and unpaid/stuck-funding recovery |

Main records: `lists`, `list_items`, `orders`, `order_events`, `substitutions`, `fee_proposals`, `order_applications`, `payments`, `order_fees`, wallet balances/ledger. Merchant mode additionally uses `order_budgets`, `rider_order_locks`, `merchant_payments`, `list_merchant_purchases`, their item rows, and the double-entry ledger.

The customer form creates the list and order in separate calls and routes to `/orders/{id}/pay`. Voice/photo attachments happen afterwards and their failures are caught (`ShoppingListModal.tsx:135–159`). Partial attachment failure and retry messaging need a visual/runtime review; this audit does not assert a user-visible defect from those catches alone.

## Journey review

| Step | Expected completion | Current evidence / health |
| --- | --- | --- |
| 1. Enter and authenticate | Clear route to own shopping service and account | Live `/shoplist` redirects to `/login`; two sign-in screens observed. Rest unverified |
| 2. Build list and destination | Item quantities/prices, voice/photos and destination persist correctly | Source traced; uploads covered by existing tests. Duplicate order creation reproduced (CON-004) |
| 3. Match a rider | Eligible available rider assigned once; other applications resolved | Applicant/assignment tests pass, including concurrent assignment and environment separation |
| 4. Fund | Customer accepts current price; selected wallet/provider charged once; principal held | Checkout/bundle tests pass for their covered scenarios; real payment collection unverified |
| 5. Shop and approve changes | Only owner approves pending changes, once, while order is active | Ownership refusal passes; replay and terminal-state defects reproduced (CON-002) |
| 6. Depart and track | Required purchases and approvals complete before delivery | Purchase requirements exist for merchant allocation; legacy pending substitution can depart (CON-003) |
| 7. Confirm receipt | Customer confirms assigned order with PIN before rider settles | Source confirms customer ownership, stage checks and PIN comparison; end-to-end visual/hardware flow unverified |
| 8. Settle | One funded amount released once, with clear fees and reconciliation | Merchant allocation tests pass; concurrent legacy payout duplicates (CON-001), legacy shortfall closes unresolved (CON-005) |
| 9. Cancel, expire or recover | Correct refund, no repeat credit, job/rider safely released | Checkout, expiry and unpaid-release tests pass for covered cases; partial purchase/dispute operations need verification |
| 10. Support and review | Staff can investigate history and resolve operational failures | Event/activity paths traced; permissions, reconciliation and real support walkthrough remain unverified |

## Module isolation and standalone shape

| Scenario | Evidence | Result |
| --- | --- | --- |
| Parent `buy` off; shopping's own switch on; direct POST `/v1/orders` | Local probe: effective `buy.shopping=false`, POST 403 | Verified refusal. `getSetting()` enforces ancestors (`lib/settings.ts:1355`), so the older service gate is sufficient |
| Shopping's own service switch off | Local probe: POST 403 `service_paused` | Verified refusal |
| Existing order continues after service paused | Explicit creation-path policy at `orders/routes.ts:403`; generic lifecycle endpoints lack a blanket module block | Source-confirmed intended behaviour; complete mid-order switch scenario not exercised |
| Live vs Practice, parent/child and sync | Existing `settings/modules.integration.test.ts` | Covered tests pass; live account configuration not inspected |
| Hidden vs inactive UI / old bookmarks | `packages/shared/src/use-modules.ts`, `ModuleGate.tsx`; customer `lib/module-routes.ts` maps `/shoplist` and `/groceries` to shopping | Source-confirmed mechanisms; rendered combinations unverified |
| All other product modules off, shopping retained | Keep **Buy parent on**, **Shopping lists on**; disable other children/clusters as desired | Candidate configuration, not a verified launch preset. No production switches changed |
| Dedicated frontend versus global service shutdown | Module flags are global platform settings; customer navigation also has its own settings | No independent Concierge app profile was established in this audit; a separate shell must reuse global operational authority |

Turning off unrelated products does not remove shared API tables, authentication, wallets, rider execution or recovery jobs. Merchant payments are a distinct operational capability: `merchantPaymentsEnabled()` also checks live custody settings and an active approval record. Keep that dependency when choosing merchant purchases; do not confuse hiding the customer Marketplace module with removing merchant operations.

Recommended direction: first harden the lifecycle, then verify a Concierge-only configuration in the existing customer app. Consider a dedicated customer shell only if branding/navigation needs justify it. Retain the API, identities, wallets, provider tools, settings and database as Taxibee does. Do not duplicate money logic into another backend.

## Admin control review

These are source checks of the control chain, not proof of current live values. The general settings write endpoint logs `settings.update` with before/after at `settings/routes.ts:1026`; module writes log `modules.update` at `:1092`.

| Rule | Stored setting / configuration | Validation + Admin surface | Assessment |
| --- | --- | --- | --- |
| Service availability and offline presentation | `modules_live`, `modules_practice`, `modules_sync`, `modules_offline_display`, `service_shopping_enabled` | `/admin/modules`; `settings/services` | Control chain found; local parent/child refusal verified |
| Shopping delivery price | `shopping_delivery_fee`, code default UGX 3,000 | `shoppingDeliveryFee` schema (`settings/routes.ts:493`), save `:855`; `settings/delivery` | Control chain found |
| Matching, deadlines and recovery | Matching modes/window/radius; `unpaid_match_release_minutes`; `job_expiry_*` | Settings validation; `settings/matching` | Control chain found; expiry and release tests pass |
| Cancellation and waiting | `time_fees`, snapshotted on order | `settings/routes.ts:466`, `:809`; `settings/delivery` | Control chain found; fee arithmetic tests pass |
| Commission, service/processing fees and provider payments | Monetization configuration and payment-provider settings | Settings validation; `settings/monetization`, `settings/payments` | Source chain found; only covered local payment behaviours verified |
| Rider reserve | Rider minimum balance settings | `settings/routes.ts:665`; `settings/rider-wallet` | Source chain found; not a full rider eligibility audit |
| Optional purchase allocation | Merchant payment/sandbox switches and live custody approval | Merchant settings/policy and approval mechanism | Enabled-path tests pass; live availability unverified |
| Shopping features and units | Shopping feature/unit settings | `settings/shopping-features`, `settings/shopping-units` | Dedicated controls exist; full validation/logging walkthrough not executed |
| Maximum order value | `max_order_value`, default UGX 5,000,000 | No Admin field or update-schema mapping found | **Incomplete (CON-006)** |
| Default delivery ETA | `orders/routes.ts:3206` falls back to 15 minutes | Rider may provide ETA; no Admin default setting found | **Incomplete (CON-006)** |

## Findings

All findings are **open**. Proposed corrections below are recommendations; production behaviour was not edited. Local observations are saved in [local-probes.json](evidence/local-probes.json); the executable is [concierge.audit.ts](../../../apps/api/audits/concierge.audit.ts). That executable records defects and is deliberately outside the normal regression suite: an exit code of zero means the probes ran, not that the service passed a launch gate.

### CON-001 — P1 — Concurrent legacy settlement credits the rider twice

**Evidence: reproduced.** `orders/routes.ts:3362` reads `Handover`, then the legacy path credits `riders.wallet_balance` at `:3437`, before the order is marked `Settle` at `:3538`. These are separate operations; there is no atomic once-only payout claim on that path.

Trigger: one legacy shopping order in `Handover`, one successful UGX 13,000 collection, two simultaneous assigned-rider POSTs to `/settle`. Actual: both return 200 and rider balance rises **UGX 26,000**. Expected: one economic payout of at most the collected amount. This affects platform funds and subsequent withdrawals. It was reproduced with the libSQL-backed D1 adapter, not against deployed D1 concurrency. Legacy orders remain supported: merchant allocation defaults off and older funded orders retain their original model (`merchants/service.ts:202`). Do not generalize this result to the guarded merchant-ledger path.

Correction: atomically couple a once-only settlement claim, balance/ledger changes and terminal state, with retry-safe recovery. Acceptance: concurrent and repeated settlement produce one payout; injected failures cannot leave an unrepeatable partial credit; cash commission is likewise deducted once; merchant and legacy paths both retain coverage.

### CON-002 — P1 — Substitution approval replays price changes and revives cancelled orders

**Evidence: reproduced.** The single decision route at `orders/routes.ts:2583` reads a substitution by ID/order without requiring pending status, adds its delta again at `:2611`, and sets `Approve` when none remain pending. It has customer ownership checks but no active-stage check. Batch decisions filter pending rows but also lack an order-stage check; their concurrency behaviour was not reproduced here.

Trigger: approve the same +UGX 1,000 substitution twice on a UGX 13,000 order. Actual: 200 twice, totals **14,000 → 15,000**. Then set that order `Cancelled` and replay approval: 200, total **16,000**, stage becomes **Approve**. Expected: a decision has one effect; terminal orders stay terminal. Another customer's attempt correctly returns 403. Impact: corrupted agreed totals and reopened jobs.

Correction: transactional pending-only decisions with allowed-stage conditions, consistent item ownership, and total bounds. Acceptance: sequential/concurrent replay changes the total once; cancelled/completed orders cannot change; rejection after approval cannot rewrite the decision; batch and single routes obey the same invariants. Validate positive/negative deltas against the order ceiling and valid nonnegative totals; those extra boundary cases remain untested.

### CON-003 — P2 — Delivery begins while a substitution remains unapproved

**Evidence: reproduced on legacy funding.** `orders/routes.ts:3171` accepts `Substitute` for departure. Merchant purchase guards follow, but the legacy path does not require pending substitution count to be zero.

Trigger: funded legacy shopping order, rider proposes an item change, then calls `/deliver` before customer approval. Actual: 200, **Deliver**, **one pending substitution**. Expected: the customer resolves proposed purchase changes before those changed goods are delivered. Impact: customers can receive an unapproved replacement and disputes become harder to resolve.

Correction: enforce pending-change resolution at the API's departure boundary with atomic state checks. Acceptance: pending substitutions block departure; approved or rejected decisions permit the appropriate next action; racing approval/cancellation/departure cannot bypass the rule; merchant purchase guards remain effective. If the product intentionally allows partial departure, define that policy and expose its operating choice in Admin rather than silently skipping approval.

### CON-004 — P2 — Repeated creation allows multiple active orders for one list

**Evidence: reproduced.** `orders/routes.ts:395–432` checks list existence and ownership; its insert at `:601` does not claim draft status or prevent another active order for the list. The resend route has extra checks; generic creation can bypass them.

Trigger: a list already has one active order; send two concurrent POST `/orders` calls with that list ID. Actual: **201 twice**, **three active orders** on the same list. Expected: a retry returns the same order or is refused until the previous active order is resolved. Impact: duplicate matching/checkout opportunities and confusing list status. This probe does not prove multiple successful charges occurred.

Correction: atomic list/order creation guard plus request idempotency, while allowing legitimate resend after cancellation. Acceptance: repeated/concurrent calls create one active order, shared caller keys cannot cross accounts, cancelled/expired lists can be explicitly resent, and split/bundled orders retain intended semantics.

### CON-005 — P2 — Legacy price increases close with an unresolved funding shortfall

**Evidence: reproduced; operating policy needs review.** Approved changes can increase `final_total` after collection. The legacy settlement branch explicitly pays only collected funds and records a shortfall (`orders/routes.ts:3378`, `:3471`), then closes the order. The fund endpoint accepts only fundable stages; no post-shopping top-up journey was established in the reviewed path.

Trigger: legacy `Handover`, final total UGX 15,000, successful collections UGX 13,000. Actual: `/settle` returns 200, stage **Settle**, rider receives **13,000**, one shortfall event is written. The payout cap prevents minting the missing UGX 2,000, which is a useful protection; it does not resolve who owes it or how it is collected.

Correction/product decision: define an Admin-controlled rule for post-funding adjustments: obtain an explicit extra payment before fulfillment, reduce the purchase to funded value, or track an expressly agreed receivable with a recovery process. Acceptance: customer/rider see agreed, funded and outstanding amounts; an order cannot appear financially resolved while an undisclosed shortfall remains; retry/refund/reconciliation tests cover the chosen policy. Review downward adjustments and unused principal separately; this audit did not reproduce legacy overcollection refunds.

### CON-006 — P2 — Operational values lack complete Admin control

**Evidence: source-confirmed.** `max_order_value` exists in defaults and `getMaxOrderValue()` (`lib/settings.ts:126`, `:1438`) and is enforced at creation (`orders/routes.ts:558`). Repository search found no corresponding field in `settings/routes.ts`, shared settings payload, or Admin pages. Departure also substitutes a literal **15-minute** ETA when neither request nor order supplies one (`orders/routes.ts:3206`). This falls short of the repository's Admin-control rule for limits and time windows.

Correction: expose the order ceiling and chosen default ETA through stored settings, validated writes, an Admin page, activity logs and safe defaults; or explicitly represent ETA as unknown instead of inventing an arrival estimate. Acceptance: both settings can be reviewed/changed through Admin, invalid values are rejected, changes are logged, and any required per-order price/fee snapshots preserve commitments already accepted. These are operating rules; bounds that protect data integrity remain structural safety rails.

## Verification log

Environment: Windows PowerShell, Node **v26.13.0**, pnpm **9.15.0**, source baseline above. Local probes and integration fixtures use disposable `file::memory:` databases and the repository SQL splitter. **184 migrations** applied successfully to the probe database; this is not evidence of the live schema. No `.env` or real accounts were used for the probes.

| Run | Result | Evidence |
| --- | --- | --- |
| Filtered API/shared frozen install, offline | Could not complete: one tarball missing from local store | Continued with registry install; not a product failure |
| `pnpm --filter api... install --frozen-lockfile --ignore-scripts` | Passed | Only test dependencies installed; lockfile unchanged |
| Eight selected existing API test files | **55 passed, 0 failed** | [Commands and results](evidence/verification.md); covers checkout, bundle funding, expiry, unpaid release, applicants, visibility, photos, modules |
| Merchant allocation/list purchases/finance and time-fee tests | **11 passed, 0 failed** | [Captured output](evidence/merchant-and-time-fees-tests.txt) |
| `pnpm exec tsx audits/concierge.audit.ts` from `apps/api` | Completed; reproduces findings, not a release pass | [Nine observations](evidence/local-probes.json) |
| Live `/shoplist` entry and email/phone entry | Captured at a **331 × 1013** viewport; stopped at unauthenticated entry | [Visual evidence](evidence/visual-review.md) |

The selected unpaid-release tests intentionally exercise provider failure and report missing MTN API-user configuration in that fixture; assertions still pass. This is not a real provider transaction. The full repository suite, application builds, screen-reader/keyboard assessment and production end-to-end transaction were not run. The probe runner adds no production application route or setting.

## Release and operational gates still open

- Retest CON-001/002 money and state invariants before launch; close CON-003/004 with regression coverage. Resolve CON-005 policy and CON-006 Admin controls.
- Run a fully authenticated customer → rider → customer → rider journey on a disposable environment, with mobile/desktop screenshots and keyboard checks. Exercise destination rejection, unpriced items, unavailable goods, price increases/decreases, attachments, network loss, refresh and double taps.
- Verify a Concierge-only module configuration, parent Buy on, all unrelated products off; confirm navigation/old bookmarks and ongoing-order recovery. Document shared wallet, rider and merchant prerequisites.
- Check deployed D1 migration inventory and provider environment, successful callback verification, real reconciliation, approved merchant custody when selected, and operational staff access. Existing `hasColumn()`/`hasTable()` fallbacks are present, but a full pre-migration audit of every hot path has not been performed.
- Verify expiry/stuck-funding cron execution, failed notification visibility, unresolved merchant purchases, cancellation after partial purchase, dispute handling and refunds with audit trails.
- Collect backup/restore, monitoring and support-recovery evidence. A local fixture passing is not a disaster-recovery exercise.
- This PR adds **no migration** and requires **no application deployment**. Any later deployment must use clean `main` equal to `origin/main` through `scripts/preflight-deploy.mjs`.

## Review log and next decisions

| Date | Review event | Outcome |
| --- | --- | --- |
| 2026-11-30 | Defined Concierge boundary from repository product description | Shopping-list service, shared platform foundations retained |
| 2026-11-30 | Created reusable module procedure and stable finding IDs | [Audit register](../README.md) is the process entry point |
| 2026-11-30 | Tested initial parent-switch concern | Cleared: ancestor handling in `getSetting()` returns 403 |
| 2026-11-30 | Ran focused existing tests and adversarial probes | 66 tests pass; five reproduced findings, one source-confirmed control gap |
| 2026-11-30 | Live entry capture | Sign-in screens reviewed; authenticated journey not claimed |
| 2026-11-30 | Initial recommendation | Harden shared engine, then verify Concierge-only profile; defer frontend extraction decision |

Follow-up reviews should append dated rows, link remediation PRs, rerun the relevant probes as **safe-behaviour regression assertions**, and record who accepted the remaining operating-policy decisions. Keep each finding open until that evidence exists. No other module has been marked audited by this work.
