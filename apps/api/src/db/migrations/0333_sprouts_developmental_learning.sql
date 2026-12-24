-- Fictional institutional Sprouts age bands, exact caregiver-led plans and reviewed observations.
-- No DOB, medical diagnosis, high-stakes score, child account, AI, or payments.
CREATE TABLE IF NOT EXISTS sprouts_learning_profiles (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL,admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),guardian_link_id TEXT NOT NULL REFERENCES sprouts_guardians(id),
 band TEXT NOT NULL CHECK(band IN ('infant','younger_toddler','older_toddler','kindergarten')),version INTEGER NOT NULL CHECK(version>=1),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected')),proposed_by TEXT NOT NULL,proposed_at TEXT NOT NULL DEFAULT(datetime('now')),
 reviewed_by TEXT,reviewed_at TEXT,UNIQUE(school_id,environment,admission_id,version),
 CHECK(proposed_by!=owner_id),CHECK(reviewed_by IS NULL OR reviewed_by=owner_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS sprouts_learning_one_pending ON sprouts_learning_profiles(school_id,environment,admission_id) WHERE status='proposed';
CREATE TABLE IF NOT EXISTS sprouts_learning_plans (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),owner_id TEXT NOT NULL,
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),profile_id TEXT NOT NULL REFERENCES sprouts_learning_profiles(id),
 plan_day TEXT NOT NULL,mode TEXT NOT NULL CHECK(mode IN ('home','onsite')),
 templates_json TEXT NOT NULL CHECK(json_valid(templates_json) AND json_array_length(templates_json) BETWEEN 1 AND 4),
 request_id TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('published','withdrawn')),created_at TEXT NOT NULL DEFAULT(datetime('now')),withdrawn_at TEXT,
 UNIQUE(school_id,environment,owner_id,request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS sprouts_learning_one_plan ON sprouts_learning_plans(school_id,environment,admission_id,plan_day,mode) WHERE status='published';
CREATE TABLE IF NOT EXISTS sprouts_learning_observations (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),plan_id TEXT NOT NULL REFERENCES sprouts_learning_plans(id),
 template_id TEXT NOT NULL,source TEXT NOT NULL CHECK(source IN ('home','onsite')),request_id TEXT NOT NULL,reporter_id TEXT NOT NULL,
 visit_id TEXT,responsibility_revision INTEGER,room_id TEXT,guardian_link_id TEXT,
 outcome TEXT NOT NULL CHECK(outcome IN ('participated','observed','adapted','declined')),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected')),recorded_at TEXT NOT NULL DEFAULT(datetime('now')),reviewed_by TEXT,reviewed_at TEXT,
 UNIQUE(school_id,environment,reporter_id,request_id),
 CHECK((source='onsite' AND visit_id IS NOT NULL AND responsibility_revision IS NOT NULL AND room_id IS NOT NULL AND guardian_link_id IS NULL) OR (source='home' AND visit_id IS NULL AND responsibility_revision IS NULL AND room_id IS NULL AND guardian_link_id IS NOT NULL)),
 CHECK(reviewed_by IS NULL OR reviewed_by!=reporter_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS sprouts_learning_one_observation ON sprouts_learning_observations(plan_id,template_id) WHERE status IN ('proposed','approved');
CREATE TABLE IF NOT EXISTS sprouts_learning_audit (
 id TEXT PRIMARY KEY,object_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),kind TEXT NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_scope BEFORE UPDATE OF school_id,environment,owner_id,admission_id,guardian_link_id,band,version,proposed_by,proposed_at ON sprouts_learning_profiles
BEGIN SELECT RAISE(ABORT,'immutable Sprouts age band proposal'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_review BEFORE UPDATE ON sprouts_learning_profiles
WHEN OLD.status!='proposed' OR NEW.status NOT IN ('approved','rejected') OR NEW.reviewed_by IS NOT NEW.owner_id OR NEW.reviewed_at IS NULL
BEGIN SELECT RAISE(ABORT,'invalid age band review'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_scope BEFORE UPDATE OF school_id,environment,owner_id,admission_id,profile_id,plan_day,mode,templates_json,request_id,created_at ON sprouts_learning_plans
BEGIN SELECT RAISE(ABORT,'immutable Sprouts activity plan'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_transition BEFORE UPDATE ON sprouts_learning_plans
WHEN OLD.status!='published' OR NEW.status!='withdrawn' OR NEW.withdrawn_at IS NULL
BEGIN SELECT RAISE(ABORT,'invalid activity withdrawal'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_scope BEFORE UPDATE OF school_id,environment,plan_id,template_id,source,request_id,reporter_id,visit_id,responsibility_revision,room_id,guardian_link_id,outcome,recorded_at ON sprouts_learning_observations
BEGIN SELECT RAISE(ABORT,'immutable developmental observation'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_review BEFORE UPDATE ON sprouts_learning_observations
WHEN OLD.status!='proposed' OR NEW.status NOT IN ('approved','rejected') OR NEW.reviewed_by IS NULL OR NEW.reviewed_by=NEW.reporter_id OR NEW.reviewed_at IS NULL
BEGIN SELECT RAISE(ABORT,'invalid developmental observation review'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_create AFTER INSERT ON sprouts_learning_profiles BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-0',NEW.id,NEW.school_id,NEW.environment,'profile',NEW.status,NEW.proposed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_change AFTER UPDATE ON sprouts_learning_profiles BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,'profile',NEW.status,NEW.reviewed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_create AFTER INSERT ON sprouts_learning_plans BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-0',NEW.id,NEW.school_id,NEW.environment,'plan',NEW.status,NEW.owner_id); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_change AFTER UPDATE ON sprouts_learning_plans BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,'plan',NEW.status,NEW.owner_id); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_create AFTER INSERT ON sprouts_learning_observations BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-0',NEW.id,NEW.school_id,NEW.environment,'observation',NEW.status,NEW.reporter_id); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_change AFTER UPDATE ON sprouts_learning_observations BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,'observation',NEW.status,NEW.reviewed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_first BEFORE INSERT ON sprouts_learning_profiles WHEN NEW.status!='proposed' OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL BEGIN SELECT RAISE(ABORT,'invalid initial developmental profile'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_first BEFORE INSERT ON sprouts_learning_plans WHEN NEW.status!='published' OR NEW.withdrawn_at IS NOT NULL BEGIN SELECT RAISE(ABORT,'invalid initial developmental plan'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_first BEFORE INSERT ON sprouts_learning_observations WHEN NEW.status!='proposed' OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL BEGIN SELECT RAISE(ABORT,'invalid initial developmental observation'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_no_delete BEFORE DELETE ON sprouts_learning_profiles BEGIN SELECT RAISE(ABORT,'immutable developmental profile history'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_no_delete BEFORE DELETE ON sprouts_learning_plans BEGIN SELECT RAISE(ABORT,'immutable developmental plan history'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_no_delete BEFORE DELETE ON sprouts_learning_observations BEGIN SELECT RAISE(ABORT,'immutable developmental observation history'); END;
