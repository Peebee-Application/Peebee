-- Internal sandbox tuition obligations, distinct from Peebee subscriptions, no payment execution.
CREATE TABLE IF NOT EXISTS school_tuition_obligations (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES edu_schools(id), environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL, admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),
 payer_id TEXT NOT NULL, payer_kind TEXT NOT NULL CHECK(payer_kind IN ('student','academic_guardian','sprouts_guardian')),
 payer_link_id TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('tuition','meals','transport','materials','activities','examination')),
 label TEXT NOT NULL, gross_ugx INTEGER NOT NULL CHECK(gross_ugx>0), waiver_ugx INTEGER NOT NULL CHECK(waiver_ugx>=0 AND waiver_ugx<=gross_ugx),
 waiver_reason TEXT NOT NULL, due_day TEXT NOT NULL, learner_ref TEXT NOT NULL, term_label TEXT NOT NULL,
 stage TEXT NOT NULL, delivery_model TEXT NOT NULL, school_name TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('proposed','issued','rejected','void')), revision INTEGER NOT NULL DEFAULT 1,
 proposed_by TEXT NOT NULL, proposed_at TEXT NOT NULL DEFAULT(datetime('now')), reviewed_by TEXT, reviewed_at TEXT, review_reason TEXT,
 voided_by TEXT, voided_at TEXT, void_reason TEXT, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(proposed_by!=owner_id), CHECK(reviewed_by IS NULL OR reviewed_by=owner_id),
 CHECK(waiver_ugx=0 OR length(waiver_reason)>0)
);
CREATE UNIQUE INDEX IF NOT EXISTS school_tuition_current_item ON school_tuition_obligations(school_id,environment,admission_id,category,label COLLATE NOCASE) WHERE status IN ('proposed','issued');
CREATE UNIQUE INDEX IF NOT EXISTS school_tuition_one_term_charge ON school_tuition_obligations(school_id,environment,admission_id) WHERE category='tuition' AND status IN ('proposed','issued');
CREATE TABLE IF NOT EXISTS school_tuition_obligation_audit (
 id TEXT PRIMARY KEY, obligation_id TEXT NOT NULL, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 revision INTEGER NOT NULL, status TEXT NOT NULL, actor_id TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_tuition_initial BEFORE INSERT ON school_tuition_obligations
WHEN NEW.status!='proposed' OR NEW.revision!=1 OR NEW.changed_by!=NEW.proposed_by OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL OR NEW.voided_by IS NOT NULL
BEGIN SELECT RAISE(ABORT,'invalid tuition draft'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_immutable BEFORE UPDATE OF school_id,environment,owner_id,admission_id,payer_id,payer_kind,payer_link_id,category,label,gross_ugx,waiver_ugx,waiver_reason,due_day,learner_ref,term_label,stage,delivery_model,school_name,proposed_by,proposed_at ON school_tuition_obligations
BEGIN SELECT RAISE(ABORT,'immutable tuition obligation'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_transition BEFORE UPDATE ON school_tuition_obligations
WHEN NEW.revision!=OLD.revision+1 OR NOT (
 (OLD.status='proposed' AND NEW.status IN ('issued','rejected') AND NEW.reviewed_by IS NEW.owner_id AND NEW.changed_by=NEW.owner_id AND NEW.reviewed_at IS NOT NULL AND length(COALESCE(NEW.review_reason,''))>0 AND NEW.voided_by IS NULL)
 OR (OLD.status='issued' AND NEW.status='void' AND NEW.voided_by IS NEW.owner_id AND NEW.changed_by=NEW.owner_id AND NEW.voided_at IS NOT NULL AND length(COALESCE(NEW.void_reason,''))>0 AND NEW.reviewed_by IS OLD.reviewed_by AND NEW.reviewed_at IS OLD.reviewed_at AND NEW.review_reason IS OLD.review_reason))
BEGIN SELECT RAISE(ABORT,'invalid tuition transition'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_no_delete BEFORE DELETE ON school_tuition_obligations BEGIN SELECT RAISE(ABORT,'immutable tuition history'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_audit_create AFTER INSERT ON school_tuition_obligations BEGIN
 INSERT INTO school_tuition_obligation_audit(id,obligation_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_audit_change AFTER UPDATE OF revision ON school_tuition_obligations BEGIN
 INSERT INTO school_tuition_obligation_audit(id,obligation_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
