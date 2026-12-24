-- Restricted school classroom interaction. Synthetic pilot only; not a public join code,
-- provider credential, attendance, billing or academic result.
CREATE TABLE IF NOT EXISTS school_private_classrooms (
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES school_academic_sessions(id),school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL,teacher_role_id TEXT NOT NULL REFERENCES school_academic_account_roles(id),teacher_role_revision INTEGER NOT NULL,
 session_revision INTEGER NOT NULL,readiness_revision INTEGER NOT NULL,offer_id TEXT NOT NULL REFERENCES school_subscription_offers(id),
 delivery_provider TEXT NOT NULL CHECK(delivery_provider IN ('interactive_only','private_cloudflare','licensed_education_player','private_conference')),
 recording_retention_days INTEGER CHECK(recording_retention_days IS NULL OR recording_retention_days BETWEEN 30 AND 1096),
 online_capacity INTEGER NOT NULL CHECK(online_capacity>0),question_limit INTEGER NOT NULL CHECK(question_limit>0),poll_limit INTEGER NOT NULL CHECK(poll_limit>0),
 status TEXT NOT NULL CHECK(status IN ('open','closed')),revision INTEGER NOT NULL DEFAULT 1,opened_by TEXT NOT NULL,opened_at TEXT NOT NULL DEFAULT(datetime('now')),closed_by TEXT,closed_at TEXT,
 UNIQUE(session_id,readiness_revision),CHECK(delivery_provider!='private_cloudflare' OR recording_retention_days IS NOT NULL),CHECK((status='open' AND closed_by IS NULL AND closed_at IS NULL) OR (status='closed' AND closed_by IS NOT NULL AND closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_one_private_room ON school_private_classrooms(session_id) WHERE status='open';
CREATE TABLE IF NOT EXISTS school_private_classroom_participants (
 id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES school_private_classrooms(id),school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 student_role_id TEXT NOT NULL REFERENCES school_academic_account_roles(id),student_role_revision INTEGER NOT NULL,admission_id TEXT NOT NULL,account_id TEXT NOT NULL,
 joined_at TEXT NOT NULL DEFAULT(datetime('now')),UNIQUE(room_id,admission_id),UNIQUE(room_id,account_id)
);
CREATE TABLE IF NOT EXISTS school_private_classroom_questions (
 id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES school_private_classrooms(id),participant_id TEXT NOT NULL REFERENCES school_private_classroom_participants(id),
 request_id TEXT NOT NULL,body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 500),status TEXT NOT NULL CHECK(status IN ('pending','answered','dismissed')),
 revision INTEGER NOT NULL DEFAULT 1,answer TEXT CHECK(answer IS NULL OR length(trim(answer)) BETWEEN 1 AND 1000),created_at TEXT NOT NULL DEFAULT(datetime('now')),reviewed_by TEXT,reviewed_at TEXT,
 UNIQUE(room_id,participant_id,request_id),CHECK((status='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND answer IS NULL) OR (status='answered' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND answer IS NOT NULL) OR (status='dismissed' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND answer IS NULL))
);
CREATE TABLE IF NOT EXISTS school_private_classroom_polls (
 id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES school_private_classrooms(id),request_id TEXT NOT NULL,prompt TEXT NOT NULL CHECK(length(trim(prompt)) BETWEEN 1 AND 300),
 options_json TEXT NOT NULL CHECK(json_valid(options_json) AND json_array_length(options_json) BETWEEN 2 AND 6),status TEXT NOT NULL CHECK(status IN ('open','closed')),
 revision INTEGER NOT NULL DEFAULT 1,opened_by TEXT NOT NULL,opened_at TEXT NOT NULL DEFAULT(datetime('now')),closed_at TEXT,closed_by TEXT,UNIQUE(room_id,request_id),CHECK((status='open' AND closed_at IS NULL AND closed_by IS NULL) OR (status='closed' AND closed_at IS NOT NULL AND closed_by IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_private_active_poll ON school_private_classroom_polls(room_id) WHERE status='open';
CREATE TABLE IF NOT EXISTS school_private_classroom_votes (
 poll_id TEXT NOT NULL REFERENCES school_private_classroom_polls(id),participant_id TEXT NOT NULL REFERENCES school_private_classroom_participants(id),choice INTEGER NOT NULL CHECK(choice BETWEEN 0 AND 5),voted_at TEXT NOT NULL DEFAULT(datetime('now')),PRIMARY KEY(poll_id,participant_id)
);
CREATE TABLE IF NOT EXISTS school_private_classroom_audit (
 id TEXT PRIMARY KEY,room_id TEXT NOT NULL,object_id TEXT NOT NULL,revision INTEGER NOT NULL,action TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_private_room_opened AFTER INSERT ON school_private_classrooms BEGIN
 INSERT INTO school_private_classroom_audit(id,room_id,object_id,revision,action,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.id,NEW.revision,'opened',NEW.opened_by);
END;
CREATE TRIGGER IF NOT EXISTS school_private_room_scope BEFORE UPDATE OF session_id,school_id,environment,owner_id,teacher_role_id,teacher_role_revision,session_revision,readiness_revision,offer_id,delivery_provider,recording_retention_days,online_capacity,question_limit,poll_limit,opened_by,opened_at ON school_private_classrooms BEGIN SELECT RAISE(ABORT,'immutable private room scope'); END;
CREATE TRIGGER IF NOT EXISTS school_private_room_transition BEFORE UPDATE ON school_private_classrooms WHEN OLD.status!='open' OR NEW.status!='closed' OR NEW.revision!=OLD.revision+1 BEGIN SELECT RAISE(ABORT,'invalid room transition'); END;
CREATE TRIGGER IF NOT EXISTS school_private_room_closed AFTER UPDATE OF status ON school_private_classrooms BEGIN
 INSERT INTO school_private_classroom_audit(id,room_id,object_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.id,NEW.revision,'closed',NEW.closed_by);
 UPDATE school_private_classroom_polls SET status='closed',revision=revision+1,closed_by=NEW.closed_by,closed_at=NEW.closed_at WHERE room_id=NEW.id AND status='open';
END;
CREATE TRIGGER IF NOT EXISTS school_private_participant_immutable BEFORE UPDATE ON school_private_classroom_participants BEGIN SELECT RAISE(ABORT,'immutable private classroom join'); END;
CREATE TRIGGER IF NOT EXISTS school_private_question_immutable BEFORE UPDATE OF room_id,participant_id,request_id,body,created_at ON school_private_classroom_questions BEGIN SELECT RAISE(ABORT,'immutable question'); END;
CREATE TRIGGER IF NOT EXISTS school_private_question_transition BEFORE UPDATE ON school_private_classroom_questions WHEN OLD.status!='pending' OR NEW.status NOT IN ('answered','dismissed') OR NEW.revision!=OLD.revision+1 BEGIN SELECT RAISE(ABORT,'question already reviewed'); END;
CREATE TRIGGER IF NOT EXISTS school_private_question_review AFTER UPDATE OF status ON school_private_classroom_questions BEGIN INSERT INTO school_private_classroom_audit(id,room_id,object_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.room_id,NEW.id,NEW.revision,NEW.status,NEW.reviewed_by); END;
CREATE TRIGGER IF NOT EXISTS school_private_poll_immutable BEFORE UPDATE OF room_id,request_id,prompt,options_json,opened_by,opened_at ON school_private_classroom_polls BEGIN SELECT RAISE(ABORT,'immutable poll'); END;
CREATE TRIGGER IF NOT EXISTS school_private_poll_transition BEFORE UPDATE ON school_private_classroom_polls WHEN OLD.status!='open' OR NEW.status!='closed' OR NEW.revision!=OLD.revision+1 BEGIN SELECT RAISE(ABORT,'invalid poll transition'); END;
CREATE TRIGGER IF NOT EXISTS school_private_poll_created AFTER INSERT ON school_private_classroom_polls BEGIN INSERT INTO school_private_classroom_audit(id,room_id,object_id,revision,action,actor_id) VALUES(NEW.id||'-1',NEW.room_id,NEW.id,NEW.revision,'poll opened',NEW.opened_by); END;
CREATE TRIGGER IF NOT EXISTS school_private_poll_closed AFTER UPDATE OF status ON school_private_classroom_polls BEGIN INSERT INTO school_private_classroom_audit(id,room_id,object_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.room_id,NEW.id,NEW.revision,'poll closed',NEW.closed_by); END;
CREATE TRIGGER IF NOT EXISTS school_private_vote_immutable BEFORE UPDATE ON school_private_classroom_votes BEGIN SELECT RAISE(ABORT,'immutable poll response'); END;
CREATE TRIGGER IF NOT EXISTS school_private_room_no_delete BEFORE DELETE ON school_private_classrooms BEGIN SELECT RAISE(ABORT,'immutable room history'); END;
CREATE TRIGGER IF NOT EXISTS school_private_audit_no_update BEFORE UPDATE ON school_private_classroom_audit BEGIN SELECT RAISE(ABORT,'immutable classroom audit'); END;
CREATE TRIGGER IF NOT EXISTS school_private_audit_no_delete BEFORE DELETE ON school_private_classroom_audit BEGIN SELECT RAISE(ABORT,'immutable classroom audit'); END;
