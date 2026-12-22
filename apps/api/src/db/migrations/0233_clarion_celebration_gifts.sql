-- Optional gifts to an explicitly enabled, named organizer wallet. No new wallet or payment provider.
CREATE TABLE IF NOT EXISTS clarion_celebration_gift_settings (
  event_id TEXT PRIMARY KEY REFERENCES clarion_celebrations(id),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS clarion_celebration_gifts (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES clarion_celebrations(id),
  guest_id TEXT NOT NULL REFERENCES clarion_celebration_guests(id),
  payer_id TEXT NOT NULL REFERENCES users(id),
  beneficiary_id TEXT NOT NULL REFERENCES users(id),
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  amount_ugx INTEGER NOT NULL CHECK(amount_ugx>0),
  request_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(payer_id,environment,request_key)
);
CREATE INDEX IF NOT EXISTS idx_clarion_celebration_gifts_event ON clarion_celebration_gifts(event_id,environment,created_at DESC);
