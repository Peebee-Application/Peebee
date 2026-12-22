# Circle cash records: review slice

This slice adds a private member statement and append-only cash records to the existing live Circle. It uses the existing Circle membership and administrator roles. It does not initiate or settle a wallet movement.

## Release control

- Migration: `apps/api/src/db/migrations/0229_clarion_circle_cash_records.sql`. Apply by hand in the intended D1 environment before enabling the feature. It is additive and can be reapplied. The API checks for both new tables and returns `cash_records_off` while absent.
- Admin: Settings → Clarion → Circle cash records. `clarion_circle_cash_config` defaults to disabled. Admin controls the maximum amount per entry and whether corrections are allowed; changes are activity logged.
- Rollback: disable the setting. Keep the append-only tables for audit and recovery. Do not delete or rewrite entries as rollback.
- Keep the flag off until migration, operating review, physical Android, TalkBack, and two-client checks are complete. This is a recordkeeping slice, not authorization to accept money.

## Semantics and permissions

- An active member sees only their own statement. A Circle administrator can see the pending review queue. Removal revokes both routes.
- A record uses a caller-supplied idempotency key, unique per Circle and submitter. A matching retry returns the first record. A conflicting reuse returns 409.
- `recorded` means entered by a member. Only another active Circle administrator can confirm or reject it. Confirmation is an independent review of a claimed cash handover, not proof of settlement.
- A correction is a new signed entry referring to a confirmed entry. It also needs independent review. Entries and reviews cannot be updated or deleted. The review insert atomically prevents the confirmed balance going below zero, including competing reviews.
- The statement totals all entries, while returning the latest 200 individual entries. Pending and confirmed totals are distinct. Private cash data is returned only by cash endpoints; it is not inserted into meeting chat, agenda, or minutes.

## Tests and remaining scope

The synthetic SQLite integration test applies all migrations in a disposable database, reapplies 0229, exercises the default-off state and rollback by flag, member/outsider/removed-member access, idempotent concurrent record submission, independent review, append-only triggers, correction, and concurrent negative-balance reviews. Existing Circle backend and Practice tests are run alongside it.

Shares, loan request/recommendation/approval, repayment, exceptions, reconciliation, cycle close/share-out, and blocking close on unresolved outcomes remain separate work. No real Circle funds, loans, contacts, calls, or payouts are used in these tests. Physical device and operating/compliance evidence is required before activation.
