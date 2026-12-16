-- A Stay intent owns the same calendar interval used by availability and host blocks.
CREATE TABLE IF NOT EXISTS stay_checkout_intents (
  id TEXT PRIMARY KEY REFERENCES stay_intervals(id),
  listing_id TEXT NOT NULL REFERENCES stay_listings(id),
  guest_id TEXT NOT NULL REFERENCES users(id),
  host_id TEXT NOT NULL REFERENCES users(id),
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  request_key TEXT NOT NULL,
  request_json TEXT NOT NULL CHECK (json_valid(request_json)),
  quote_json TEXT NOT NULL CHECK (json_valid(quote_json)),
  listing_title TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency = 'UGX'),
  total_ugx INTEGER NOT NULL CHECK (total_ugx > 0),
  host_fee_bps INTEGER NOT NULL CHECK (host_fee_bps BETWEEN 0 AND 10000),
  host_fee_ugx INTEGER NOT NULL CHECK (host_fee_ugx BETWEEN 0 AND total_ugx),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (environment, guest_id, request_key)
);
CREATE INDEX IF NOT EXISTS stay_checkout_intents_guest ON stay_checkout_intents(environment, guest_id);

-- A late payment must enter reconciliation, not revive a released or expired reservation.
CREATE TRIGGER IF NOT EXISTS stay_interval_no_stale_confirmation BEFORE UPDATE OF status ON stay_intervals
WHEN NEW.status = 'confirmed'
  AND (OLD.status = 'released' OR (OLD.status = 'held'
    AND OLD.hold_until_ms <= (unixepoch('now') * 1000 + CAST(substr(strftime('%f', 'now'), 4, 3) AS INTEGER))))
BEGIN SELECT RAISE(ABORT, 'stay_hold_expired'); END;

-- Pricing/fee records are immutable; payment and settlement state belong to separate records.
CREATE TRIGGER IF NOT EXISTS stay_checkout_intent_immutable BEFORE UPDATE ON stay_checkout_intents
BEGIN SELECT RAISE(ABORT, 'stay_checkout_snapshot_immutable'); END;
