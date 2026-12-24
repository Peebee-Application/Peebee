-- Internal school progression decisions. No accredited credential or tuition entitlement.
CREATE TABLE IF NOT EXISTS school_progression_policies (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES edu_schools(id),environment TEXT NOT NULL CHECK(environment='sandbox'),
 intake_id TEXT NOT NULL REFERENCES school_academic_calendar_intakes(id),stage TEXT NOT NULL CHECK(stage IN ('foundations','academy','compass')),
 owner_id TEXT NOT NULL REFERENCES users(id),minimum_percent INTEGER NOT NULL CHECK(minimum_percent BETWEEN 0 AND 100),
 require_exam_pass INTEGER NOT NULL CHECK(require_exam_pass IN (0,1)),minimum_credits INTEGER NOT NULL CHECK(minimum_credits>=0),
 subjects_json TEXT NOT NULL CHECK(json_valid(subjects_json) AND json_array_length(subjects_json)>0),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,intake_id,owner_id),
 CHECK((stage='compass' AND minimum_credits>0) OR (stage!='compass' AND minimum_credits=0))
);
CREATE TABLE IF NOT EXISTS school_progression_decisions (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),
 policy_id TEXT NOT NULL REFERENCES school_progression_policies(id),admission_revision INTEGER NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1),revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)),
 outcome TEXT NOT NULL CHECK(outcome IN ('progression_approved','support_required','credit_requirements_met','credit_review_required')),
 rationale TEXT NOT NULL CHECK(length(rationale) BETWEEN 1 AND 2000),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected','finalized')),
 proposed_by TEXT NOT NULL,reviewed_by TEXT,reviewed_at TEXT,finalized_at TEXT,
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,admission_id,version),
 CHECK(reviewed_by IS NULL OR reviewed_by!=proposed_by)
);
CREATE UNIQUE INDEX IF NOT EXISTS school_progression_one_pending ON school_progression_decisions(school_id,environment,admission_id) WHERE status='proposed';
CREATE TABLE IF NOT EXISTS school_progression_audit (
 id TEXT PRIMARY KEY,decision_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 revision INTEGER NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_progression_policy_immutable BEFORE UPDATE ON school_progression_policies
BEGIN SELECT RAISE(ABORT,'immutable school progression criteria'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_policy_no_delete BEFORE DELETE ON school_progression_policies
BEGIN SELECT RAISE(ABORT,'immutable school progression criteria'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_decision_scope BEFORE UPDATE OF school_id,environment,admission_id,policy_id,admission_revision,version,evidence_json,outcome,rationale,proposed_by ON school_progression_decisions
BEGIN SELECT RAISE(ABORT,'immutable school progression proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_decision_first BEFORE INSERT ON school_progression_decisions
WHEN NEW.status!='proposed' OR NEW.revision!=1 OR NEW.changed_by!=NEW.proposed_by OR NEW.reviewed_by IS NOT NULL OR NEW.finalized_at IS NOT NULL
BEGIN SELECT RAISE(ABORT,'invalid progression proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_decision_transition BEFORE UPDATE OF status ON school_progression_decisions
WHEN NEW.revision!=OLD.revision+1 OR NOT (
 (OLD.status='proposed' AND NEW.status IN ('approved','rejected') AND NEW.reviewed_by=NEW.changed_by AND NEW.reviewed_by!=NEW.proposed_by AND NEW.reviewed_at IS NOT NULL)
 OR (OLD.status='approved' AND NEW.status='finalized' AND NEW.changed_by=NEW.proposed_by AND NEW.finalized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT,'invalid progression review transition'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_audit_create AFTER INSERT ON school_progression_decisions
BEGIN INSERT INTO school_progression_audit(id,decision_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_progression_audit_change AFTER UPDATE OF revision ON school_progression_decisions WHEN NEW.revision!=OLD.revision
BEGIN INSERT INTO school_progression_audit(id,decision_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
-- Once a school freezes criteria for an intake, even legacy admission writes
-- must not complete a term without the matching independently finalized record.
CREATE TRIGGER IF NOT EXISTS school_progression_required_for_completion
 BEFORE UPDATE OF status ON school_academic_admissions
WHEN OLD.status!='completed' AND NEW.status='completed'
 AND EXISTS(SELECT 1 FROM school_progression_policies p JOIN school_academic_calendar_intakes i ON i.id=p.intake_id AND i.school_id=p.school_id AND i.environment=p.environment
 WHERE p.school_id=OLD.school_id AND p.environment=OLD.environment AND i.stage=OLD.stage AND i.intake_label=OLD.term_label)
 AND NOT EXISTS(SELECT 1 FROM school_progression_decisions d JOIN school_progression_policies p ON p.id=d.policy_id
 WHERE d.admission_id=OLD.id AND d.school_id=OLD.school_id AND d.environment=OLD.environment AND d.status='finalized' AND d.admission_revision=OLD.revision
 AND d.changed_by=NEW.actor_id AND p.owner_id=(SELECT owner_id FROM edu_schools WHERE id=OLD.school_id))
BEGIN SELECT RAISE(ABORT,'formal progression decision required'); END;
