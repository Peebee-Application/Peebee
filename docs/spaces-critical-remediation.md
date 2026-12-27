# Spaces critical recovery — 25 December 2026

This is a targeted safety patch, not operational acceptance of the entire four-category product.

## Changes and release prerequisites

- Refunding the first pre-arrival Stay receipt cancels the linked booking, clears private access and releases its exact shared calendar interval in the same ledger transaction. Retrying the same verified payment recovers the receipt without another debit.
- Support closure and financial authorization are separate. Unresolved cases block release atomically; the reviewer cannot be either booking party. Actual independent intake/arrival acknowledgement and currently active verification are required before guest-authorized release, including the effective service date for supplemental receipts.
- A refund after arrival is a financial adjustment, not an eviction or release of goods. Both sides acknowledge an evidence-backed return before explicit closure; no access is retained after return/closure. Access to future bookings is time-limited (Admin-controlled lead minutes).
- Storage intake checks booked time, actual quantity and facility outstanding stock. Full-batch releases must match acknowledged intake. Pending/confirmed intake prevents refunds until an independently confirmed complete return. An unresolved linked Work pickup prevents recording a return. Partial returns and disputed/legacy discrepancies still need an operational adjudication workflow.
- Pausing discovery and new booking/payment actions preserves scoped recovery, refunds, case review, handover evidence and closure. Recovery access is not authority to create a new booking. Live Stay discovery does not bypass verification when Spaces is paused.
- Media permissions use exact environment and listing ownership; private images stay scoped to participants. Static WebP containers with metadata/animation or invalid structure are rejected. Full server-side decode, retention policy and archival evidence review remain outstanding.

## Manual migration

Apply `apps/api/src/db/migrations/0370_spaces_recovery_guards.sql` through the repository's **Apply reviewed database migration** workflow from reviewed clean main. It uses only existing tables, adds an index and trigger, and repairs a precisely linked cancelled/refunded Stay only if the original refund has matching balanced live ledger evidence and no recorded handover. Ambiguous cases are not silently repaired. New code remains usable before this additive migration; do not reapply the historic 0201/0202 migration.

Before applying, verify live D1 schema, no competing migration reservation, exact merged SHA and green checks. After applying, verify the new trigger/index and counts of stale intervals, confirm existing controls and do not enable or modify payment rails. Use a forward repair in a reconciliation incident; do not blindly reverse the data repair or drop evidence.

## Deliberately not represented as complete

- Category-specific leases, recurring contract/arrears and termination adjudication, inventory/meter inspections, Office room/seat/attendee operations, actual multi-unit Stay operations, no-show, overtime, maintenance and calendar sync.
- Multiple storage batches, partial returns, weight and sensor-verified temperature, verified worker chain-of-custody and discrepancy adjudication, independent Finance exception/reversal workflow.
- Full provider portfolio console, real identity/licence/registry and ownership review, authentic signed-in live roles and physical handover, independent device acceptance, real payment-provider settlement and fiscal integrations.

No real purchase, booking, payout, contact or physical custody was performed during isolated API testing. No broad activation is authorized by a passing code test.
