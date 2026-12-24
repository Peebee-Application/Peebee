-- Immutable internal term statements, not a credential or external accreditation.
CREATE TABLE IF NOT EXISTS school_academic_statements (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment='sandbox'),owner_id TEXT NOT NULL,
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),
 decision_id TEXT NOT NULL REFERENCES school_progression_decisions(id), decision_revision INTEGER NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1), revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 status TEXT NOT NULL CHECK(status IN ('proposed','released','rejected','revoked')),
 proposed_by TEXT NOT NULL,proposed_at TEXT NOT NULL DEFAULT(datetime('now')),
 reviewed_by TEXT,reviewed_at TEXT,review_reason TEXT,revoked_by TEXT,revoked_at TEXT,revocation_reason TEXT,
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,admission_id,version), CHECK(proposed_by!=owner_id),
 CHECK(reviewed_by IS NULL OR (reviewed_by=owner_id AND reviewed_by!=proposed_by)),
 CHECK(revoked_by IS NULL OR revoked_by=owner_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS school_statement_one_current ON school_academic_statements(school_id,environment,admission_id) WHERE status IN ('proposed','released');
CREATE TABLE IF NOT EXISTS school_academic_statement_audit (
 id TEXT PRIMARY KEY,statement_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 revision INTEGER NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_statement_first BEFORE INSERT ON school_academic_statements
WHEN NEW.status!='proposed' OR NEW.revision!=1 OR NEW.changed_by!=NEW.proposed_by OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL OR NEW.revoked_by IS NOT NULL
BEGIN SELECT RAISE(ABORT,'invalid statement proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_statement_scope BEFORE UPDATE OF school_id,environment,owner_id,admission_id,decision_id,decision_revision,version,snapshot_json,proposed_by,proposed_at ON school_academic_statements
BEGIN SELECT RAISE(ABORT,'immutable statement snapshot'); END;
CREATE TRIGGER IF NOT EXISTS school_statement_transition BEFORE UPDATE ON school_academic_statements
WHEN NEW.revision!=OLD.revision+1 OR NOT (
 (OLD.status='proposed' AND NEW.status IN ('released','rejected') AND NEW.reviewed_by IS NEW.owner_id AND NEW.changed_by=NEW.owner_id AND NEW.reviewed_at IS NOT NULL AND NEW.revoked_by IS NULL AND COALESCE(length(NEW.review_reason),0)>0)
 OR (OLD.status='released' AND NEW.status='revoked' AND NEW.changed_by=NEW.owner_id AND NEW.revoked_by IS NEW.owner_id AND NEW.revoked_at IS NOT NULL AND COALESCE(length(NEW.revocation_reason),0)>0 AND NEW.reviewed_by IS OLD.reviewed_by AND NEW.reviewed_at IS OLD.reviewed_at AND NEW.review_reason IS OLD.review_reason))
BEGIN SELECT RAISE(ABORT,'invalid statement transition'); END;
CREATE TRIGGER IF NOT EXISTS school_statement_no_delete BEFORE DELETE ON school_academic_statements
BEGIN SELECT RAISE(ABORT,'immutable statement history'); END;
CREATE TRIGGER IF NOT EXISTS school_statement_audit_create AFTER INSERT ON school_academic_statements
BEGIN INSERT INTO school_academic_statement_audit(id,statement_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_statement_audit_change AFTER UPDATE OF revision ON school_academic_statements
BEGIN INSERT INTO school_academic_statement_audit(id,statement_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
