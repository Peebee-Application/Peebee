-- Restricted institutional classroom readiness, not a live stream or media grant.
CREATE TABLE IF NOT EXISTS school_classroom_readiness (
 session_id TEXT PRIMARY KEY REFERENCES school_academic_sessions(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL, teacher_role_id TEXT NOT NULL REFERENCES school_academic_account_roles(id),
 teacher_role_revision INTEGER NOT NULL, session_revision INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('proposed','checked','approved','withdrawn')),
 capture_mode TEXT NOT NULL CHECK(capture_mode IN ('fixed_indoor','portable_indoor','portable_outdoor')),
 audio_checked INTEGER NOT NULL DEFAULT 0 CHECK(audio_checked IN (0,1)),
 video_checked INTEGER NOT NULL DEFAULT 0 CHECK(video_checked IN (0,1)),
 backup_checked INTEGER NOT NULL DEFAULT 0 CHECK(backup_checked IN (0,1)),
 safeguarding_checked INTEGER NOT NULL DEFAULT 0 CHECK(safeguarding_checked IN (0,1)),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(status NOT IN ('checked','approved') OR (audio_checked=1 AND video_checked=1 AND backup_checked=1 AND safeguarding_checked=1))
);
CREATE TABLE IF NOT EXISTS school_classroom_readiness_audit (
 id TEXT PRIMARY KEY, session_id TEXT NOT NULL, school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'), revision INTEGER NOT NULL,
 status TEXT NOT NULL, capture_mode TEXT NOT NULL, actor_id TEXT NOT NULL,
 teacher_role_id TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_classroom_readiness_created AFTER INSERT ON school_classroom_readiness BEGIN
 INSERT INTO school_classroom_readiness_audit(id,session_id,school_id,environment,revision,status,capture_mode,actor_id,teacher_role_id)
 VALUES(NEW.session_id||'-'||NEW.revision,NEW.session_id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.capture_mode,NEW.changed_by,NEW.teacher_role_id);
END;
CREATE TRIGGER IF NOT EXISTS school_classroom_readiness_changed AFTER UPDATE OF revision ON school_classroom_readiness WHEN NEW.revision!=OLD.revision BEGIN
 INSERT INTO school_classroom_readiness_audit(id,session_id,school_id,environment,revision,status,capture_mode,actor_id,teacher_role_id)
 VALUES(NEW.session_id||'-'||NEW.revision,NEW.session_id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.capture_mode,NEW.changed_by,NEW.teacher_role_id);
END;
CREATE TRIGGER IF NOT EXISTS school_classroom_readiness_scope BEFORE UPDATE OF session_id,school_id,environment ON school_classroom_readiness BEGIN
 SELECT RAISE(ABORT,'immutable classroom readiness scope');
END;
