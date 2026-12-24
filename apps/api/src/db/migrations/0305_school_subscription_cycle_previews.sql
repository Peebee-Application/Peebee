-- Institutional platform subscription lifecycle projection. Never an invoice or payment.
CREATE TABLE IF NOT EXISTS school_subscription_contract_previews (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL REFERENCES edu_schools(id) ON DELETE CASCADE,
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 offer_id TEXT NOT NULL REFERENCES school_subscription_offers(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL REFERENCES users(id),
 offer_revision INTEGER NOT NULL,
 stage TEXT NOT NULL CHECK(stage IN ('sprouts','foundations','academy','compass')),
 delivery_model TEXT NOT NULL CHECK(delivery_model IN ('physical','virtual','rotating_hybrid')),
 plan_json TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('scheduled_preview','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 next_cycle INTEGER NOT NULL DEFAULT 1 CHECK(next_cycle>=1),
 trial_ends_at TEXT NOT NULL,
 next_due_at TEXT NOT NULL,
 started_at TEXT NOT NULL DEFAULT(datetime('now')),
 cancelled_at TEXT,
 changed_by TEXT NOT NULL,
 UNIQUE(offer_id),
 CHECK((status='cancelled' AND cancelled_at IS NOT NULL) OR (status='scheduled_preview' AND cancelled_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_one_contract_preview ON school_subscription_contract_previews(school_id,environment) WHERE status='scheduled_preview';
CREATE TABLE IF NOT EXISTS school_subscription_cycle_previews (
 id TEXT PRIMARY KEY,
 contract_id TEXT NOT NULL REFERENCES school_subscription_contract_previews(id) ON DELETE CASCADE,
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 cycle_number INTEGER NOT NULL CHECK(cycle_number>=1),
 measured_students INTEGER NOT NULL CHECK(measured_students>=0),
 estimate_json TEXT NOT NULL,
 measured_at TEXT NOT NULL DEFAULT(datetime('now')),
 period_start TEXT NOT NULL,
 period_end TEXT NOT NULL,
 grace_until TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('quoted','acknowledged','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(contract_id,cycle_number),
 CHECK(period_end>period_start AND grace_until>=period_end)
);
CREATE TABLE IF NOT EXISTS school_subscription_preview_audit (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 object_kind TEXT NOT NULL CHECK(object_kind IN ('contract','cycle')),
 object_id TEXT NOT NULL,
 revision INTEGER NOT NULL,
 action TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_contract_preview_fixed_terms BEFORE UPDATE OF school_id,environment,offer_id,owner_id,offer_revision,stage,delivery_model,plan_json,trial_ends_at,started_at ON school_subscription_contract_previews
BEGIN
 SELECT RAISE(ABORT,'immutable school contract preview');
END;
CREATE TRIGGER IF NOT EXISTS school_cycle_preview_fixed_snapshot BEFORE UPDATE OF contract_id,school_id,environment,cycle_number,measured_students,estimate_json,measured_at,period_start,period_end,grace_until ON school_subscription_cycle_previews
BEGIN
 SELECT RAISE(ABORT,'immutable school cycle preview');
END;
CREATE TRIGGER IF NOT EXISTS school_contract_preview_start AFTER INSERT ON school_subscription_contract_previews
BEGIN
 INSERT INTO school_subscription_preview_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'contract',NEW.id,NEW.revision,'started',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_contract_preview_change AFTER UPDATE OF revision ON school_subscription_contract_previews WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO school_subscription_preview_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'contract',NEW.id,NEW.revision,
 CASE WHEN NEW.status='cancelled' THEN 'cancelled' ELSE 'next_cycle_scheduled' END,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_cycle_preview_quote AFTER INSERT ON school_subscription_cycle_previews
BEGIN
 INSERT INTO school_subscription_preview_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'cycle',NEW.id,NEW.revision,'quoted',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_cycle_preview_decision AFTER UPDATE OF revision ON school_subscription_cycle_previews WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO school_subscription_preview_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'cycle',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_cycle_preview_advance AFTER UPDATE OF status ON school_subscription_cycle_previews
WHEN OLD.status='quoted' AND NEW.status='acknowledged'
BEGIN
 UPDATE school_subscription_contract_previews SET next_cycle=next_cycle+1,next_due_at=NEW.period_end,revision=revision+1,changed_by=NEW.changed_by
 WHERE id=NEW.contract_id AND school_id=NEW.school_id AND environment=NEW.environment AND status='scheduled_preview' AND next_cycle=NEW.cycle_number;
END;
CREATE TRIGGER IF NOT EXISTS school_contract_preview_cancel AFTER UPDATE OF status ON school_subscription_contract_previews
WHEN OLD.status='scheduled_preview' AND NEW.status='cancelled'
BEGIN
 UPDATE school_subscription_cycle_previews SET status='cancelled',revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now')
 WHERE contract_id=NEW.id AND school_id=NEW.school_id AND environment=NEW.environment AND status='quoted';
END;
