-- Explicit, sandbox-only institutional platform fee settlement; never tuition,
-- a provider payout, live money, or an activation of school features.
CREATE TABLE IF NOT EXISTS school_subscription_sandbox_settlements (
 id TEXT PRIMARY KEY,
 cycle_id TEXT NOT NULL UNIQUE REFERENCES school_subscription_cycle_previews(id),
 contract_id TEXT NOT NULL REFERENCES school_subscription_contract_previews(id),
 school_id TEXT NOT NULL REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL REFERENCES users(id),
 cycle_revision INTEGER NOT NULL CHECK(cycle_revision>=2),
 amount_ugx INTEGER NOT NULL CHECK(amount_ugx>=0),
 method TEXT NOT NULL CHECK(method IN ('sandbox_wallet','zero_charge')),
 ledger_key TEXT UNIQUE,
 settled_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK((amount_ugx=0 AND method='zero_charge' AND ledger_key IS NULL) OR
       (amount_ugx>0 AND method='sandbox_wallet' AND ledger_key IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_school_sandbox_settlement_school ON school_subscription_sandbox_settlements(school_id,environment,settled_at);
CREATE TRIGGER IF NOT EXISTS school_subscription_settlement_exact_scope
 BEFORE INSERT ON school_subscription_sandbox_settlements
WHEN NOT EXISTS(SELECT 1 FROM school_subscription_cycle_previews q
 JOIN school_subscription_contract_previews c ON c.id=q.contract_id AND c.school_id=q.school_id AND c.environment=q.environment
 WHERE q.id=NEW.cycle_id AND q.contract_id=NEW.contract_id AND q.school_id=NEW.school_id AND q.environment=NEW.environment
 AND c.owner_id=NEW.owner_id AND q.status='acknowledged' AND q.revision=NEW.cycle_revision
 AND json_extract(q.estimate_json,'$.totalUgx')=NEW.amount_ugx)
BEGIN
 SELECT RAISE(ABORT,'invalid school subscription settlement scope');
END;
CREATE TRIGGER IF NOT EXISTS school_subscription_settlement_immutable_update
 BEFORE UPDATE ON school_subscription_sandbox_settlements
BEGIN
 SELECT RAISE(ABORT,'immutable school subscription settlement');
END;
CREATE TRIGGER IF NOT EXISTS school_subscription_settlement_immutable_delete
 BEFORE DELETE ON school_subscription_sandbox_settlements
BEGIN
 SELECT RAISE(ABORT,'immutable school subscription settlement');
END;
