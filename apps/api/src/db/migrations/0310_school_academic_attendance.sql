-- Fictional academic attendance is explicitly recorded, never inferred from streaming.
CREATE TABLE IF NOT EXISTS school_academic_attendance (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 session_id TEXT NOT NULL REFERENCES school_academic_sessions(id), admission_id TEXT NOT NULL,
 learner_ref TEXT NOT NULL CHECK(learner_ref GLOB 'DEMO-*'), planned_mode TEXT NOT NULL CHECK(planned_mode IN ('onsite','online')),
 result TEXT NOT NULL CHECK(result IN ('present','late','absent','excused')), actual_mode TEXT CHECK(actual_mode IN ('onsite','online')),
 pending_result TEXT CHECK(pending_result IN ('present','late','absent','excused')), pending_mode TEXT CHECK(pending_mode IN ('onsite','online')),
 correction_reason TEXT CHECK(correction_reason IN ('entry_error','verified_late_arrival','verified_mode_change','approved_excuse')),
 requested_by TEXT, revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, action TEXT NOT NULL CHECK(action IN ('recorded','correction_requested','correction_approved','correction_rejected')),
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(session_id,admission_id),
 CHECK((result IN ('present','late') AND actual_mode IS NOT NULL) OR (result IN ('absent','excused') AND actual_mode IS NULL)),
 CHECK((pending_result IS NULL AND pending_mode IS NULL AND requested_by IS NULL AND correction_reason IS NULL) OR (pending_result IN ('present','late') AND pending_mode IS NOT NULL AND requested_by IS NOT NULL AND correction_reason IS NOT NULL) OR (pending_result IN ('absent','excused') AND pending_mode IS NULL AND requested_by IS NOT NULL AND correction_reason IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS school_academic_attendance_audit (
 id TEXT PRIMARY KEY, attendance_id TEXT NOT NULL, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 revision INTEGER NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL, result TEXT NOT NULL, actual_mode TEXT,
 pending_result TEXT, pending_mode TEXT, correction_reason TEXT, requested_by TEXT, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS academic_attendance_create AFTER INSERT ON school_academic_attendance BEGIN
 INSERT INTO school_academic_attendance_audit(id,attendance_id,school_id,environment,revision,action,actor_id,result,actual_mode,pending_result,pending_mode,correction_reason,requested_by) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.action,NEW.changed_by,NEW.result,NEW.actual_mode,NEW.pending_result,NEW.pending_mode,NEW.correction_reason,NEW.requested_by);
END;
CREATE TRIGGER IF NOT EXISTS academic_attendance_update AFTER UPDATE OF revision ON school_academic_attendance WHEN NEW.revision!=OLD.revision BEGIN
 INSERT INTO school_academic_attendance_audit(id,attendance_id,school_id,environment,revision,action,actor_id,result,actual_mode,pending_result,pending_mode,correction_reason,requested_by) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.action,NEW.changed_by,NEW.result,NEW.actual_mode,COALESCE(NEW.pending_result,OLD.pending_result),CASE WHEN NEW.action IN ('correction_approved','correction_rejected') THEN OLD.pending_mode ELSE NEW.pending_mode END,COALESCE(NEW.correction_reason,OLD.correction_reason),COALESCE(NEW.requested_by,OLD.requested_by));
END;
CREATE TRIGGER IF NOT EXISTS academic_attendance_immutable_scope BEFORE UPDATE OF school_id,environment,session_id,admission_id,learner_ref,planned_mode ON school_academic_attendance BEGIN
 SELECT RAISE(ABORT,'immutable attendance snapshot');
END;
