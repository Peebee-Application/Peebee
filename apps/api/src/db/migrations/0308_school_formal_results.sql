-- Synthetic school exam protocols and independently reviewed result history.
CREATE TABLE IF NOT EXISTS school_exam_rules (
 session_id TEXT PRIMARY KEY REFERENCES school_academic_sessions(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 session_revision INTEGER NOT NULL, owner_id TEXT NOT NULL,
 max_points INTEGER NOT NULL CHECK(max_points>0), pass_points INTEGER CHECK(pass_points IS NULL OR pass_points BETWEEN 0 AND max_points),
 created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_exam_rules_immutable BEFORE UPDATE ON school_exam_rules BEGIN
 SELECT RAISE(ABORT,'immutable exam grading rules');
END;
CREATE TABLE IF NOT EXISTS school_exam_results (
 id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES school_exam_rules(session_id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'), admission_id TEXT NOT NULL,
 learner_ref TEXT NOT NULL CHECK(learner_ref GLOB 'DEMO-*'), max_points INTEGER NOT NULL CHECK(max_points>0),
 approved_points INTEGER CHECK(approved_points BETWEEN 0 AND max_points),
 pending_points INTEGER CHECK(pending_points BETWEEN 0 AND max_points),
 pending_reason TEXT CHECK(pending_reason IN ('initial_mark','entry_error','moderated_mark','appeal_review')),
 submitted_by TEXT, submitted_role_id TEXT, submitted_role_revision INTEGER,
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('submitted','released','rejected')),
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(session_id,admission_id),
 CHECK((pending_points IS NULL AND pending_reason IS NULL AND submitted_by IS NULL AND submitted_role_id IS NULL AND submitted_role_revision IS NULL) OR
 (pending_points IS NOT NULL AND pending_reason IS NOT NULL AND submitted_by IS NOT NULL AND submitted_role_id IS NOT NULL AND submitted_role_revision IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS school_exam_result_audit (
 id TEXT PRIMARY KEY,result_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 revision INTEGER NOT NULL,action TEXT NOT NULL,actor_id TEXT NOT NULL,
 approved_points INTEGER,pending_points INTEGER,pending_reason TEXT,submitted_by TEXT,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_exam_result_created AFTER INSERT ON school_exam_results BEGIN
 INSERT INTO school_exam_result_audit(id,result_id,school_id,environment,revision,action,actor_id,approved_points,pending_points,pending_reason,submitted_by)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.action,NEW.changed_by,NEW.approved_points,NEW.pending_points,NEW.pending_reason,NEW.submitted_by);
END;
CREATE TRIGGER IF NOT EXISTS school_exam_result_changed AFTER UPDATE OF revision ON school_exam_results WHEN NEW.revision!=OLD.revision BEGIN
 INSERT INTO school_exam_result_audit(id,result_id,school_id,environment,revision,action,actor_id,approved_points,pending_points,pending_reason,submitted_by)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.action,NEW.changed_by,NEW.approved_points,COALESCE(NEW.pending_points,OLD.pending_points),COALESCE(NEW.pending_reason,OLD.pending_reason),COALESCE(NEW.submitted_by,OLD.submitted_by));
END;
CREATE TRIGGER IF NOT EXISTS school_exam_result_scope BEFORE UPDATE OF session_id,school_id,environment,admission_id,learner_ref,max_points ON school_exam_results BEGIN
 SELECT RAISE(ABORT,'immutable formal result scope');
END;
