-- Self-drive post-remediation P0 follow-up (0353):
-- 1. Bind handover/return PINs to exact inspection_id + inspection_version.
-- 2. Separate physical vehicle/key return confirmation from financial damage disputes.
-- 3. Track no-show timestamps and positive funding provenance (quarantine ambiguous legacy rows).
-- 4. Extension base_ends_at, quote_version, renter_accepted_at, and expiry.
-- 5. Vehicle maintenance/blackout windows for cross-service calendar authority.
-- Strictly additive; does not touch or reapply 0351.

ALTER TABLE rentals ADD COLUMN handover_pin_inspection_id TEXT;
ALTER TABLE rentals ADD COLUMN handover_pin_inspection_version INTEGER;
ALTER TABLE rentals ADD COLUMN return_pin_inspection_id TEXT;
ALTER TABLE rentals ADD COLUMN return_pin_inspection_version INTEGER;
ALTER TABLE rentals ADD COLUMN physical_return_confirmed_at TEXT;
ALTER TABLE rentals ADD COLUMN physical_return_confirmed_by TEXT;
ALTER TABLE rentals ADD COLUMN keys_returned_confirmed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rentals ADD COLUMN no_show_at TEXT;
ALTER TABLE rentals ADD COLUMN no_show_by TEXT;
ALTER TABLE rentals ADD COLUMN funding_provenance TEXT NOT NULL DEFAULT 'legacy_unverified';

-- Positive provenance backfill: only rows with actual wallet_ledger hold or deposit_ledger_tx are verified;
-- rows marked 'funded' with zero positive ledger evidence are quarantined for Finance review.
UPDATE rentals
SET funding_provenance = 'verified_ledger'
WHERE deposit_ledger_tx IS NOT NULL
   OR EXISTS (
     SELECT 1 FROM wallet_ledger wl
     WHERE wl.user_id = rentals.renter_id
       AND wl.environment = rentals.environment
       AND wl.idempotency_key = 'car-rental-hold:' || rentals.id
       AND wl.amount < 0
   );

UPDATE rentals
SET funding_provenance = 'ambiguous_quarantined'
WHERE funding_provenance = 'legacy_unverified'
  AND funding_status = 'funded'
  AND settled_at IS NULL;

UPDATE rentals
SET keys_returned_confirmed = 1,
    physical_return_confirmed_at = COALESCE(returned_at, settled_at)
WHERE status = 'completed' AND keys_returned_confirmed = 0;

ALTER TABLE rental_extensions ADD COLUMN base_ends_at TEXT;
ALTER TABLE rental_extensions ADD COLUMN quote_version TEXT;
ALTER TABLE rental_extensions ADD COLUMN renter_accepted_at TEXT;
ALTER TABLE rental_extensions ADD COLUMN expires_at TEXT;

CREATE TABLE IF NOT EXISTS vehicle_blackouts (
  id TEXT PRIMARY KEY,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'maintenance',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_vehicle_blackouts_vehicle_env ON vehicle_blackouts(vehicle_id, environment, starts_at, ends_at);
