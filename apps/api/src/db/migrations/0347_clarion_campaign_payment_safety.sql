-- Additive; old payment/receipt rows stay intact. Apply before enabling the hardened payment flow.
ALTER TABLE donations ADD COLUMN request_fingerprint TEXT;
ALTER TABLE donations ADD COLUMN checkout_redirect_url TEXT;
CREATE TABLE IF NOT EXISTS campaign_refund_intents (
 donation_id TEXT PRIMARY KEY REFERENCES donations(id),
 cause_id TEXT NOT NULL REFERENCES causes(id),
 environment TEXT NOT NULL CHECK (environment IN ('sandbox','live')),
 state TEXT NOT NULL CHECK (state IN ('requested','pending','confirmed','failed','manual_review')),
 reason TEXT NOT NULL,
 provider TEXT,
 provider_ref TEXT,
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_campaign_refund_cause ON campaign_refund_intents(cause_id, environment, state);

CREATE TABLE IF NOT EXISTS campaign_refund_cases (
 cause_id TEXT PRIMARY KEY REFERENCES causes(id),
 environment TEXT NOT NULL CHECK (environment IN ('sandbox','live')),
 reason TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
