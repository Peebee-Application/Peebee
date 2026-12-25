-- Operator evidence references only. No credentials or customer data belong here.
CREATE TABLE IF NOT EXISTS sacco_live_authorizations (
  id TEXT PRIMARY KEY,
  product TEXT NOT NULL CHECK(product IN ('circle_finance','circle_cash','stage_digital')),
  evidence TEXT NOT NULL CHECK(json_valid(evidence)),
  proposed_by TEXT NOT NULL,
  proposed_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL CHECK(status IN ('proposed','approved','revoked')),
  approved_by TEXT,
  approved_at TEXT,
  revoked_by TEXT,
  revoked_at TEXT,
  CHECK(approved_by IS NULL OR approved_by<>proposed_by)
);
CREATE UNIQUE INDEX IF NOT EXISTS sacco_live_one_current
  ON sacco_live_authorizations(product) WHERE status IN ('proposed','approved');
