-- Sandbox-only restrictions on NEW contribution intents; outstanding obligations
-- and historical records retain their original settlement workflow.
-- Append-only revisions, including NULL (inherit), preserve exact prior policies.
CREATE TABLE IF NOT EXISTS sacco_checkout_policy (
  revision INTEGER PRIMARY KEY AUTOINCREMENT,
  product TEXT NOT NULL CHECK(product IN ('circle','stage')),
  scope_id TEXT NOT NULL,
  mode TEXT CHECK(mode IN ('off','cash','digital','both')),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK(product <> 'stage' OR mode IS NULL OR mode IN ('off','cash'))
);
CREATE INDEX IF NOT EXISTS sacco_checkout_policy_scope ON sacco_checkout_policy(product,scope_id,revision DESC);
CREATE TRIGGER IF NOT EXISTS sacco_checkout_policy_no_update BEFORE UPDATE ON sacco_checkout_policy
BEGIN SELECT RAISE(ABORT,'immutable_checkout_policy'); END;
CREATE TRIGGER IF NOT EXISTS sacco_checkout_policy_no_delete BEFORE DELETE ON sacco_checkout_policy
BEGIN SELECT RAISE(ABORT,'immutable_checkout_policy'); END;
CREATE TABLE IF NOT EXISTS sacco_checkout_acceptances (
  product TEXT NOT NULL CHECK(product IN ('circle','stage')),
  record_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  cycle_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('cash','digital','both')),
  rail TEXT NOT NULL CHECK(rail IN ('cash','digital')),
  accepted_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(product,record_id)
);
CREATE TRIGGER IF NOT EXISTS sacco_checkout_acceptances_no_update BEFORE UPDATE ON sacco_checkout_acceptances
BEGIN SELECT RAISE(ABORT,'immutable_checkout_acceptance'); END;
CREATE TRIGGER IF NOT EXISTS sacco_checkout_acceptances_no_delete BEFORE DELETE ON sacco_checkout_acceptances
BEGIN SELECT RAISE(ABORT,'immutable_checkout_acceptance'); END;
