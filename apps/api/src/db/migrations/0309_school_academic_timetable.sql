-- Synthetic academic scheduling, separate from Sprouts care and paid course enrolment.
CREATE TABLE IF NOT EXISTS school_timetable_capacity (
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 onsite_limit INTEGER NOT NULL CHECK(onsite_limit>=0),
 revision INTEGER NOT NULL DEFAULT 1,
 changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(school_id,environment)
);
CREATE TABLE IF NOT EXISTS school_timetable_rooms (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 room_ref TEXT NOT NULL CHECK(room_ref GLOB 'DEMO-*'), capacity INTEGER NOT NULL CHECK(capacity>0),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')), revision INTEGER NOT NULL DEFAULT 1,
 created_by TEXT NOT NULL, changed_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,room_ref)
);
CREATE TABLE IF NOT EXISTS school_academic_cohorts (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, class_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 stage TEXT NOT NULL CHECK(stage IN ('foundations','academy','compass')), delivery_model TEXT NOT NULL CHECK(delivery_model IN ('physical','virtual','rotating_hybrid')),
 cohort_ref TEXT NOT NULL CHECK(cohort_ref GLOB 'DEMO-*'), revision INTEGER NOT NULL DEFAULT 1,
 created_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,class_id,environment,cohort_ref)
);
CREATE TABLE IF NOT EXISTS school_academic_cohort_members (
 id TEXT PRIMARY KEY, cohort_id TEXT NOT NULL REFERENCES school_academic_cohorts(id),
 school_id TEXT NOT NULL, class_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 admission_id TEXT NOT NULL, learner_ref TEXT NOT NULL CHECK(learner_ref GLOB 'DEMO-*'),
 status TEXT NOT NULL CHECK(status IN ('active','removed')), revision INTEGER NOT NULL DEFAULT 1,
 changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_one_active_rotation ON school_academic_cohort_members(school_id,class_id,environment,learner_ref) WHERE status='active';
CREATE TABLE IF NOT EXISTS school_academic_sessions (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, class_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 stage TEXT NOT NULL CHECK(stage IN ('foundations','academy','compass')), session_ref TEXT NOT NULL CHECK(session_ref GLOB 'DEMO-*'),
 kind TEXT NOT NULL CHECK(kind IN ('lesson','exam','activity','practical')),
 starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
 room_id TEXT REFERENCES school_timetable_rooms(id), onsite_seats INTEGER NOT NULL CHECK(onsite_seats>=0), online_seats INTEGER NOT NULL CHECK(online_seats>=0),
 cohort_json TEXT NOT NULL, roster_json TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('scheduled','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(ends_at>starts_at AND onsite_seats+online_seats>0),
 CHECK((onsite_seats=0 AND room_id IS NULL) OR (onsite_seats>0 AND room_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_school_timetable_overlap ON school_academic_sessions(school_id,environment,status,starts_at,ends_at);
CREATE TABLE IF NOT EXISTS school_timetable_audit (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 kind TEXT NOT NULL CHECK(kind IN ('capacity','room','cohort','membership','session')),
 object_id TEXT NOT NULL, revision INTEGER NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_timetable_capacity_created AFTER INSERT ON school_timetable_capacity
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.school_id||'-capacity-'||NEW.revision,NEW.school_id,NEW.environment,'capacity',NEW.school_id,NEW.revision,'configured',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_capacity_updated AFTER UPDATE OF revision ON school_timetable_capacity WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.school_id||'-capacity-'||NEW.revision,NEW.school_id,NEW.environment,'capacity',NEW.school_id,NEW.revision,'configured',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_room_created AFTER INSERT ON school_timetable_rooms
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-1',NEW.school_id,NEW.environment,'room',NEW.id,1,'created',NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_cohort_created AFTER INSERT ON school_academic_cohorts
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-1',NEW.school_id,NEW.environment,'cohort',NEW.id,NEW.revision,'created',NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_member_added AFTER INSERT ON school_academic_cohort_members
BEGIN
 UPDATE school_academic_cohorts SET revision=revision+1 WHERE id=NEW.cohort_id AND school_id=NEW.school_id AND environment=NEW.environment;
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'membership',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_member_removed AFTER UPDATE OF status ON school_academic_cohort_members WHEN NEW.status!=OLD.status
BEGIN
 UPDATE school_academic_cohorts SET revision=revision+1 WHERE id=NEW.cohort_id AND school_id=NEW.school_id AND environment=NEW.environment;
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'membership',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_session_created AFTER INSERT ON school_academic_sessions
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'session',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_session_cancelled AFTER UPDATE OF status ON school_academic_sessions WHEN NEW.status!=OLD.status
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'session',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_session_frozen BEFORE UPDATE OF school_id,class_id,environment,stage,session_ref,kind,starts_at,ends_at,room_id,onsite_seats,online_seats,cohort_json,roster_json ON school_academic_sessions
BEGIN
 SELECT RAISE(ABORT,'immutable timetable session snapshot');
END;

CREATE TRIGGER IF NOT EXISTS school_timetable_room_updated AFTER UPDATE OF revision ON school_timetable_rooms WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'room',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
