-- Fuel voucher refund intent is written with the closing status or receipt.
-- Previously issued vouchers have no reliable original-wallet identity.
-- NULL means manual verification is required, never guess a destination.
ALTER TABLE fuel_codes ADD COLUMN hold_wallet_kind TEXT CHECK (hold_wallet_kind IN ('customer', 'rider'));
ALTER TABLE fuel_codes ADD COLUMN refund_due_ugx INTEGER NOT NULL DEFAULT 0 CHECK (refund_due_ugx >= 0);
ALTER TABLE fuel_codes ADD COLUMN refund_posted_at TEXT;
CREATE INDEX IF NOT EXISTS fuel_codes_pending_refund
  ON fuel_codes (rider_id, environment, created_at)
  WHERE refund_due_ugx > 0 AND refund_posted_at IS NULL;
