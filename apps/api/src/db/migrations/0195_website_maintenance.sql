-- Website maintenance (Admin → Settings → Website maintenance).
-- "Notify me when it's back" sign-ups from the maintenance page on peebee.online / www.peebee.online. One row per
-- address (unique on the lower-cased email), so signing up twice never sends two emails. When an admin switches
-- maintenance off, each row with notified_at IS NULL gets one "We're back" email; a sender claims rows first
-- (claim_token / claimed_at) so a retry, a repeat toggle or the background sweep can never email the same person twice.
-- Until this file is applied the maintenance switch stays unavailable in Admin and the rest of the platform is unchanged.
CREATE TABLE IF NOT EXISTS website_maintenance_subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  email_normalized TEXT NOT NULL UNIQUE,
  phone TEXT,
  source_host TEXT,
  ip_hash TEXT,
  claim_token TEXT,
  claimed_at TEXT,
  notified_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- The sender only ever reads rows still waiting for their email.
CREATE INDEX IF NOT EXISTS idx_website_maintenance_subscribers_waiting ON website_maintenance_subscribers (notified_at, created_at);
