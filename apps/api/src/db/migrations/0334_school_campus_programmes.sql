-- Sandbox institutional Campus curriculum and programme registration, not accreditation.
CREATE TABLE IF NOT EXISTS school_campus_programmes (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES edu_schools(id),environment TEXT NOT NULL CHECK(environment='sandbox'),owner_id TEXT NOT NULL,
 intake_id TEXT NOT NULL REFERENCES school_academic_calendar_intakes(id),version INTEGER NOT NULL CHECK(version>=1),
 faculty TEXT NOT NULL,department TEXT NOT NULL,programme_code TEXT NOT NULL,programme_name TEXT NOT NULL,
 subjects_json TEXT NOT NULL CHECK(json_valid(subjects_json) AND json_array_length(subjects_json)>0),subject_names_json TEXT NOT NULL CHECK(json_valid(subject_names_json)),minimum_credits INTEGER NOT NULL CHECK(minimum_credits>0),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected')),proposed_by TEXT NOT NULL,proposed_at TEXT NOT NULL DEFAULT(datetime('now')),
 reviewed_by TEXT,reviewed_at TEXT,UNIQUE(school_id,environment,intake_id,version),CHECK(proposed_by!=owner_id),CHECK(reviewed_by IS NULL OR reviewed_by=owner_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS school_campus_programme_one ON school_campus_programmes(school_id,environment,intake_id) WHERE status IN ('proposed','approved');
CREATE TABLE IF NOT EXISTS school_campus_registrations (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),owner_id TEXT NOT NULL,
 programme_id TEXT NOT NULL REFERENCES school_campus_programmes(id),admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),admission_revision INTEGER NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1),status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected','revoked')),
 proposed_by TEXT NOT NULL,proposed_at TEXT NOT NULL DEFAULT(datetime('now')),reviewed_by TEXT,reviewed_at TEXT,revoked_at TEXT,
 UNIQUE(school_id,environment,admission_id,version),CHECK(proposed_by!=owner_id),CHECK(reviewed_by IS NULL OR reviewed_by=owner_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS school_campus_registration_one ON school_campus_registrations(school_id,environment,admission_id) WHERE status IN ('proposed','approved');
CREATE TABLE IF NOT EXISTS school_campus_audit (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),object_id TEXT NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_campus_programme_first BEFORE INSERT ON school_campus_programmes WHEN NEW.status!='proposed' OR NEW.reviewed_by IS NOT NULL BEGIN SELECT RAISE(ABORT,'invalid Campus proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_scope BEFORE UPDATE OF school_id,environment,owner_id,intake_id,version,faculty,department,programme_code,programme_name,subjects_json,subject_names_json,minimum_credits,proposed_by,proposed_at ON school_campus_programmes BEGIN SELECT RAISE(ABORT,'immutable Campus curriculum'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_review BEFORE UPDATE ON school_campus_programmes WHEN OLD.status!='proposed' OR NEW.status NOT IN ('approved','rejected') OR NEW.reviewed_by IS NOT NEW.owner_id OR NEW.reviewed_at IS NULL BEGIN SELECT RAISE(ABORT,'invalid Campus curriculum review'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_first BEFORE INSERT ON school_campus_registrations WHEN NEW.status!='proposed' OR NEW.reviewed_by IS NOT NULL BEGIN SELECT RAISE(ABORT,'invalid Campus registration proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_scope BEFORE UPDATE OF school_id,environment,owner_id,programme_id,admission_id,admission_revision,version,proposed_by,proposed_at ON school_campus_registrations BEGIN SELECT RAISE(ABORT,'immutable programme registration'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_review BEFORE UPDATE ON school_campus_registrations WHEN NOT (
 (OLD.status='proposed' AND NEW.status IN ('approved','rejected') AND NEW.reviewed_by IS NEW.owner_id AND NEW.reviewed_at IS NOT NULL AND NEW.revoked_at IS NULL)
 OR (OLD.status='approved' AND NEW.status='revoked' AND NEW.revoked_at IS NOT NULL AND NEW.reviewed_by IS OLD.reviewed_by AND NEW.reviewed_at IS OLD.reviewed_at))
BEGIN SELECT RAISE(ABORT,'invalid Campus registration review'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_create AFTER INSERT ON school_campus_programmes BEGIN INSERT INTO school_campus_audit(id,school_id,environment,object_id,kind,status,actor_id) VALUES(NEW.id||'-'||NEW.status,NEW.school_id,NEW.environment,NEW.id,'programme',NEW.status,NEW.proposed_by); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_change AFTER UPDATE ON school_campus_programmes BEGIN INSERT INTO school_campus_audit(id,school_id,environment,object_id,kind,status,actor_id) VALUES(NEW.id||'-'||NEW.status,NEW.school_id,NEW.environment,NEW.id,'programme',NEW.status,NEW.reviewed_by); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_create AFTER INSERT ON school_campus_registrations BEGIN INSERT INTO school_campus_audit(id,school_id,environment,object_id,kind,status,actor_id) VALUES(NEW.id||'-'||NEW.status,NEW.school_id,NEW.environment,NEW.id,'registration',NEW.status,NEW.proposed_by); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_change AFTER UPDATE ON school_campus_registrations BEGIN INSERT INTO school_campus_audit(id,school_id,environment,object_id,kind,status,actor_id) VALUES(NEW.id||'-'||NEW.status,NEW.school_id,NEW.environment,NEW.id,'registration',NEW.status,NEW.owner_id); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_no_delete BEFORE DELETE ON school_campus_programmes BEGIN SELECT RAISE(ABORT,'immutable Campus programme history'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_no_delete BEFORE DELETE ON school_campus_registrations BEGIN SELECT RAISE(ABORT,'immutable Campus registration history'); END;
-- A programme-specific intake cannot get a different frozen progression credit policy.
CREATE TRIGGER IF NOT EXISTS school_campus_progression_match BEFORE INSERT ON school_progression_policies
WHEN NEW.stage='compass' AND EXISTS(SELECT 1 FROM school_campus_programmes c WHERE c.school_id=NEW.school_id AND c.environment=NEW.environment AND c.intake_id=NEW.intake_id AND c.owner_id=NEW.owner_id AND c.status='approved' AND (c.subjects_json!=NEW.subjects_json OR c.minimum_credits!=NEW.minimum_credits))
BEGIN SELECT RAISE(IGNORE); END;
-- Optional Admin requirement enforced atomically, including on legacy admission paths.
CREATE TRIGGER IF NOT EXISTS school_campus_admission_guard BEFORE UPDATE OF status ON school_academic_admissions
WHEN NEW.stage='compass' AND NEW.environment='sandbox' AND NEW.status IN ('enrolled','completed') AND NEW.status!=OLD.status
 AND COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.requireCampusProgramme') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),0)=1
 AND NOT EXISTS(SELECT 1 FROM school_campus_registrations r JOIN school_campus_programmes c ON c.id=r.programme_id AND c.school_id=r.school_id AND c.environment=r.environment AND c.owner_id=r.owner_id AND c.status='approved'
 JOIN school_academic_calendar_intakes i ON i.id=c.intake_id AND i.school_id=c.school_id AND i.environment=c.environment AND i.stage='compass' AND i.intake_label=NEW.term_label
 JOIN edu_schools s ON s.id=r.school_id AND s.owner_id=r.owner_id AND s.status='active'
 WHERE r.admission_id=NEW.id AND r.school_id=NEW.school_id AND r.environment=NEW.environment AND r.status='approved'
 AND (NEW.status!='enrolled' OR r.admission_revision=OLD.revision)
 AND (NEW.status!='completed' OR EXISTS(SELECT 1 FROM school_progression_policies k JOIN school_progression_decisions d ON d.policy_id=k.id AND d.admission_id=NEW.id AND d.school_id=k.school_id AND d.environment=k.environment AND d.status='finalized' AND d.admission_revision=OLD.revision WHERE k.school_id=c.school_id AND k.environment=c.environment AND k.owner_id=c.owner_id AND k.intake_id=c.intake_id AND k.subjects_json=c.subjects_json AND k.minimum_credits=c.minimum_credits)))
BEGIN SELECT RAISE(IGNORE); END;
-- A programme's formal cohort membership must reference a subject in its frozen curriculum.
CREATE TRIGGER IF NOT EXISTS school_campus_cohort_subject_guard BEFORE INSERT ON school_academic_cohort_members
WHEN NEW.environment='sandbox' AND NEW.status='active' AND EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.id=NEW.admission_id AND a.school_id=NEW.school_id AND a.environment=NEW.environment AND a.stage='compass')
 AND (COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.requireCampusProgramme') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),0)=1 OR EXISTS(SELECT 1 FROM school_campus_registrations r WHERE r.admission_id=NEW.admission_id AND r.school_id=NEW.school_id AND r.environment=NEW.environment AND r.status='approved'))
 AND NOT EXISTS(SELECT 1 FROM school_campus_registrations r JOIN school_campus_programmes c ON c.id=r.programme_id AND c.school_id=r.school_id AND c.environment=r.environment AND c.owner_id=r.owner_id AND c.status='approved' JOIN edu_schools s ON s.id=r.school_id AND s.owner_id=r.owner_id JOIN json_each(c.subjects_json) j WHERE r.admission_id=NEW.admission_id AND r.school_id=NEW.school_id AND r.environment=NEW.environment AND r.status='approved' AND json_extract(j.value,'$.classId')=NEW.class_id)
BEGIN SELECT RAISE(IGNORE); END;
