-- 0356_selfdrive_sd3_hardening.sql
-- Additive Self-Drive SD3 hardening:
--  - SD3-01: Immutable server-side rental quotes & extension terms version
--  - SD3-02: Independent staff verification flags for renter driving permit & vehicle insurance/roadworthiness
--  - SD3-03: Authorized emergency custody override audit columns on rentals
--  - SD3-04: Strict ledger-backed funding provenance reconciliation (quarantines any row lacking real wallet_ledger debit)

-- 1. Independent renter permit verification metadata (SD3-02)
ALTER TABLE selfdrive_renter_kyc ADD COLUMN permit_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE selfdrive_renter_kyc ADD COLUMN permit_verified_by TEXT;
ALTER TABLE selfdrive_renter_kyc ADD COLUMN permit_verified_at TEXT;

-- 2. Independent vehicle insurance & roadworthiness verification metadata on rental_listings (SD3-02)
ALTER TABLE rental_listings ADD COLUMN insurance_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rental_listings ADD COLUMN insurance_verified_by TEXT;
ALTER TABLE rental_listings ADD COLUMN insurance_verified_at TEXT;
ALTER TABLE rental_listings ADD COLUMN roadworthy_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rental_listings ADD COLUMN roadworthy_verified_by TEXT;
ALTER TABLE rental_listings ADD COLUMN roadworthy_verified_at TEXT;

-- 3. Immutable quote binding & authorized emergency custody audit fields on rentals (SD3-01, SD3-03)
ALTER TABLE rentals ADD COLUMN quote_id TEXT;
ALTER TABLE rentals ADD COLUMN emergency_override_reason TEXT;
ALTER TABLE rentals ADD COLUMN emergency_override_by TEXT;
ALTER TABLE rentals ADD COLUMN emergency_override_at TEXT;

-- 4. Extension terms version tracking (SD3-01)
ALTER TABLE rental_extensions ADD COLUMN terms_version TEXT;

-- 5. Server-authoritative immutable rental quotes (SD3-01)
CREATE TABLE IF NOT EXISTS rental_quotes (
  id TEXT PRIMARY KEY,
  renter_id TEXT NOT NULL REFERENCES users(id),
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  environment TEXT NOT NULL DEFAULT 'live',
  period_type TEXT NOT NULL DEFAULT 'full_day',
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  days INTEGER NOT NULL,
  hours INTEGER NOT NULL,
  daily_price INTEGER NOT NULL,
  rent_amount INTEGER NOT NULL,
  deposit_amount INTEGER NOT NULL,
  total_amount INTEGER NOT NULL,
  quote_version TEXT NOT NULL,
  terms_version TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_rental_quotes_renter ON rental_quotes (renter_id, vehicle_id, environment, created_at DESC);

-- 6. Strict ledger-backed funding provenance reconciliation (SD3-04):
--    ONLY rows with a genuine matching negative debit in wallet_ledger for (renter_id, environment, car-rental-hold:<id>)
--    qualify as 'verified_ledger'. Any funded/legacy row lacking actual ledger proof (regardless of deposit class)
--    is quarantined as 'ambiguous_quarantined' so cancel/recover can never fabricate wallet credit.
UPDATE rentals
SET funding_provenance = 'verified_ledger'
WHERE EXISTS (
  SELECT 1 FROM wallet_ledger wl
  WHERE wl.user_id = rentals.renter_id
    AND wl.environment = rentals.environment
    AND wl.idempotency_key = 'car-rental-hold:' || rentals.id
    AND wl.amount < 0
);

UPDATE rentals
SET funding_provenance = 'ambiguous_quarantined'
WHERE status IN ('requested', 'approved', 'active', 'disputed')
  AND funding_status IN ('funded', 'legacy')
  AND NOT EXISTS (
    SELECT 1 FROM wallet_ledger wl
    WHERE wl.user_id = rentals.renter_id
      AND wl.environment = rentals.environment
      AND wl.idempotency_key = 'car-rental-hold:' || rentals.id
      AND wl.amount < 0
  );
