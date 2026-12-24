-- School-authored session lesson workspace, separate from AI Learn and public courses.
CREATE TABLE IF NOT EXISTS school_session_lesson_plans (
 session_id TEXT PRIMARY KEY REFERENCES school_academic_sessions(id),
 school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 session_revision INTEGER NOT NULL,owner_id TEXT NOT NULL,teacher_role_id TEXT NOT NULL,teacher_role_revision INTEGER NOT NULL,
 draft_json TEXT NOT NULL CHECK(json_valid(draft_json)),
 status TEXT NOT NULL CHECK(status IN ('draft','submitted','rejected','published','withdrawn')),
 revision INTEGER NOT NULL CHECK(revision>=1),active_version INTEGER,
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE IF NOT EXISTS school_session_lesson_versions (
 session_id TEXT NOT NULL REFERENCES school_session_lesson_plans(session_id),
 school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 version INTEGER NOT NULL,owner_id TEXT NOT NULL,session_revision INTEGER NOT NULL,
 content_json TEXT NOT NULL CHECK(json_valid(content_json) AND json_type(content_json,'$.teacherNotes') IS NULL),
 approved_by TEXT NOT NULL,published_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(session_id,version)
);
CREATE TABLE IF NOT EXISTS school_session_lesson_audit (
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 revision INTEGER NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE IF NOT EXISTS school_session_lesson_responses (
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 version INTEGER NOT NULL,admission_id TEXT NOT NULL,student_role_id TEXT NOT NULL,student_role_revision INTEGER NOT NULL,
 response TEXT NOT NULL CHECK(length(response) BETWEEN 1 AND 4000),feedback TEXT,feedback_by TEXT,
 revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(session_id,version,admission_id),FOREIGN KEY(session_id,version) REFERENCES school_session_lesson_versions(session_id,version)
);
CREATE TRIGGER IF NOT EXISTS school_lesson_version_immutable BEFORE UPDATE ON school_session_lesson_versions
BEGIN SELECT RAISE(ABORT,'immutable school lesson publication'); END;
CREATE TRIGGER IF NOT EXISTS school_lesson_version_no_delete BEFORE DELETE ON school_session_lesson_versions
BEGIN SELECT RAISE(ABORT,'immutable school lesson publication'); END;
CREATE TRIGGER IF NOT EXISTS school_lesson_plan_scope BEFORE UPDATE OF session_id,school_id,environment ON school_session_lesson_plans
BEGIN SELECT RAISE(ABORT,'immutable school lesson scope'); END;
CREATE TRIGGER IF NOT EXISTS school_lesson_response_immutable BEFORE UPDATE OF session_id,school_id,environment,version,admission_id,student_role_id,student_role_revision,response ON school_session_lesson_responses
BEGIN SELECT RAISE(ABORT,'immutable school lesson response'); END;
CREATE TRIGGER IF NOT EXISTS school_lesson_plan_created AFTER INSERT ON school_session_lesson_plans
BEGIN INSERT INTO school_session_lesson_audit(id,session_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.session_id||'-'||NEW.revision,NEW.session_id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_lesson_plan_changed AFTER UPDATE OF revision ON school_session_lesson_plans WHEN OLD.revision!=NEW.revision
BEGIN
 INSERT INTO school_session_lesson_audit(id,session_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.session_id||'-'||NEW.revision,NEW.session_id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by);
 INSERT INTO school_session_lesson_versions(session_id,school_id,environment,version,owner_id,session_revision,content_json,approved_by)
 SELECT NEW.session_id,NEW.school_id,NEW.environment,NEW.revision,NEW.owner_id,NEW.session_revision,json_remove(NEW.draft_json,'$.teacherNotes'),NEW.changed_by
 WHERE NEW.status='published' AND OLD.status='submitted' AND NEW.active_version=NEW.revision;
END;
