# Concierge remediation and retest

Date: **2026-11-30, Africa/Kampala**. Scope: the six findings in the [initial audit](README.md), based on `376935b1b66f29a6afcfc4dea3c110bd712fefda`. The original observations and screenshots are retained as historical evidence. This review records code changes and local verification; it does not establish production deployment, provider success, or authenticated visual sign-off.

## Finding disposition

| Finding | Implementation | Retest | Status |
| --- | --- | --- | --- |
| CON-001: duplicate legacy payout | Plain Concierge settlement commits the stage claim, payout/commission, unused-budget refund, ledger entries, list completion and event atomically. A completed retry returns the existing order. Only the winning completion runs optional incentives. | Concurrent/repeated payout; cash commission; balanced ledger; injected failure with rollback/retry; sandbox isolation | Fixed in code; release pending |
| CON-002: replayed approval / reopened cancellation | Pending-only single/batch decisions use a guarded transaction for the total, decision and stage. Proposal creation is guarded against concurrent departure. Item IDs must belong to the order's list. Fee decisions also guard stage, pending status and current total. | Concurrent replay, reversal after approval, cancelled/completed orders, batch decisions, negative totals and cross-list items | Fixed in code; release pending |
| CON-003: departure before approval | Both the precheck and atomic departure statement require no pending item/fee decision. Funded Concierge totals must fit their paid budget before departure. | Pending approval refused; rejection resolves it; departure, configured ETA and customer PIN handover succeed | Fixed in code; release pending |
| CON-004: duplicate active list orders | The creation statement refuses a second active order on the same list. Optional `Idempotency-Key` uses an account-scoped deterministic order ID and atomically records the input fingerprint; replay returns the order and changed input is refused. | Concurrent creation; cancelled-list reuse; concurrent keyed replay; changed input; same key under another account | Fixed in code; release pending |
| CON-005: silent shortfall completion | New approved changes cannot exceed the collected base budget. Existing unfunded legacy totals cannot depart or settle; the rider can propose a funded total for customer approval. Decreases return unused funds atomically at settlement. | Funded increase/pending collection refused; existing shortfall stays open with no payout; customer-approved reduction unblocks it; original shared wallet and restricted credit refunds | Fixed under the funded-budget policy; release pending |
| CON-006: incomplete Admin controls | Stored, validated controls for maximum order value, default ETA and post-payment Concierge changes appear on Admin → Delivery pricing and in the settings DTO. Generic settings activity logs include before/after values. | Invalid values refused; values persist and are returned; activity log written; order ceiling and departure ETA enforced | Fixed in code; release pending |

## Operating policy

Admin → Delivery pricing now offers:

- **Maximum order value:** `max_order_value`, default UGX 5,000,000; validated range UGX 500–100,000,000. It is the existing platform ceiling, so new food/other orders using that ceiling also follow it. Existing accepted totals are not retroactively rewritten; a reduction from an already accepted larger total is permitted.
- **Default delivery ETA:** `delivery_default_eta_minutes`, default 15 minutes; validated range 1–1,440. An explicit rider ETA or an estimate already on the order takes precedence.
- **Shopping price changes:** `concierge_price_changes`, default `within_funded_amount`; alternative `before_funding`. This field also requires `payments.manage`, in addition to settings permissions. Both modes require customer approval and prevent spending uncollected funds.

The default allows a paid list to change within its funded budget. A price reduction returns unused funds at completion; it does not silently pay the original higher price to the rider. Wallet-funded cash returns to the original wallet/owner, including a named shared wallet. External collections without a wallet source return to the customer's primary Peebee wallet, matching cancellation semantics. Promotional credit returns as credit with its original partner, campaign and expiry restrictions; it never becomes withdrawable cash. Multiple distinct paying wallets require support review rather than guessing how to divide a refund.

Discounted paid orders require support review before their total changes: their accepted discount and promotion commitments are locked together. A discount is counted when checking the original funded budget, so a legitimate discounted order is not treated as underfunded. No additional collection/top-up, credit/debt product, or automatic charge was introduced.

For an existing legacy shortfall, no money moves and the order remains open. The rider proposes a total within the paid budget and the customer explicitly accepts it. If Admin has selected changes only before funding, support must review the operating policy/order instead. There is no automatic write-off or silent charge.

## Implementation boundaries and rollout

- The new atomic money path applies to **plain Concierge shopping orders on the legacy funds model** (`type=shopping`, no restaurant/store, not `merchant_allocations_v1`). Existing merchant allocation and other products retain their settlement services. Creation and decision/departure guards protect the shared order paths where applicable; this is not a claim that every other module's settlement was audited or fixed.
- Existing optional incentives/reporting remain post-settlement work and run for the winning completion only. Their existing best-effort recovery limitations are not reclassified as atomic principal settlement. Core payout/refund completion rolls back together on a database failure.
- **No migration is required.** Existing tables and the repository's atomic-batch guard are used. Where optional double-entry accounting tables have not landed, the same atomic balance/state batch runs without them. This fallback is locally tested; it does not certify every historical partial schema.
- Deploy the API before the changed Admin and Customer applications, using the normal PR/clean-main/preflight workflow. This document does not authorize or claim a manual production settings change.
- A new separate Concierge frontend was not needed to fix these findings. The shared platform remains the implementation boundary.

## Verification record

Environment: Windows, pnpm 9.15.0. Initial checks used Node v26.13.0; the final selected suite and focused retest used **Node v22.23.5**, matching CI's Node 22 major version. Local integration databases are disposable and use the repository's complete migration set. Authentication and wallet owners are synthetic. No provider credentials or production transactions were used.

The new [Concierge regression suite](../../../apps/api/src/orders/concierge-integrity.integration.test.ts) contains **16 named cases plus its parent test**. See [the captured focused run](evidence/remediation-integrity-tests.txt). The failure-injection case intentionally produces a database error, verifies that money, ledger entries and terminal state were rolled back, and then verifies that retry succeeds; that diagnostic is not a failing assertion.

The broader selected suite covers Concierge, checkout, bundle funding, expiry/unpaid release, assignment/applicants, visibility/photos, module switches, merchant finance/list purchases, time fees, bidding/pre-migration bidding, and ride prepayment. The **final Node 22 run passed 98 tests, zero failures**: [captured log](evidence/remediation-node22-tests.txt). The final command, from `apps/api`, was:

```powershell
npx --yes --package=node@22 node --import tsx --test --test-concurrency=4 src/orders/concierge-integrity.integration.test.ts src/orders/checkout.integration.test.ts src/orders/bundle-payment.integration.test.ts src/orders/expiry.integration.test.ts src/orders/unpaid-release.integration.test.ts src/orders/applicants.integration.test.ts src/orders/visibility.test.ts src/orders/order-photos.test.ts src/settings/modules.integration.test.ts src/merchants/service.test.ts src/merchants/list-purchases.test.ts src/merchants/finance.integration.test.ts src/orders/time-fees.test.ts src/orders/bidding.integration.test.ts src/orders/bidding-premigration.integration.test.ts src/orders/ride-prepay.integration.test.ts
```

Earlier Node 26 combined runs are [retained](evidence/remediation-tests-parallel.txt), including the [bounded-concurrency recheck](evidence/remediation-tests.txt): their 98 assertions passed, but the unpaid-release test-file process reported failure at completion. The unpaid-release file passed [in isolation](evidence/remediation-unpaid-release-recheck.txt), and the Concierge/unpaid-release pair passed [together](evidence/remediation-process-diagnostic.txt). Do not count those failed combined process runs as passes or claim their exact cause was diagnosed. Repeating the selected suite on CI's Node major version resolved the verification run without changing unrelated test logic.

API, Admin and Customer TypeScript checks (`pnpm exec tsc --noEmit` in each app) completed with exit status zero and no diagnostics. ESLint passed for the two edited TSX files. See [check results](evidence/remediation-typechecks.json). The React review checked existing component patterns, consistent field fills, labels, required/range validation, loading/save/error handling and use of the existing Select control. No new UI library or colour token was introduced. These source checks do not replace the remaining authenticated visual walkthrough.

## Remaining release verification

The code findings above have local regression evidence. Authenticated mobile/desktop visual review, real payment/provider reconciliation, deployed D1 concurrency, live settings and deployment verification are still separate release gates from the initial audit. Optional incentives, dispute operations and other modules are not given a blanket pass by these tests. Record the merged PR, deployment commit, production smoke checks and any accepted operating-policy changes here when those steps are actually completed.
