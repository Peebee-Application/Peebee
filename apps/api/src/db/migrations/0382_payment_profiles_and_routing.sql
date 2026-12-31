-- Multi-profile payment aggregator keys and scoped (module / unit / global)
-- routing rules. Keeps existing `payment_credentials` untouched as the
-- legacy/default fallback so deployments before this migration is applied
-- continue working without interruption.
--
-- Values in `payment_profile_credentials` are AES-256-GCM encrypted before
-- storage — see ../../lib/crypto.ts and ../../payments/profiles.ts.

CREATE TABLE IF NOT EXISTS payment_profiles (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  label TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'live',
  is_default INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_payment_profiles_provider
  ON payment_profiles (provider, enabled);

CREATE TABLE IF NOT EXISTS payment_profile_credentials (
  profile_id TEXT NOT NULL,
  field TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (profile_id, field),
  FOREIGN KEY (profile_id) REFERENCES payment_profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payment_routing_rules (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('global', 'module', 'unit')),
  scope_key TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES payment_profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_payment_routing_scope
  ON payment_routing_rules (scope_type, scope_key, enabled, priority);
