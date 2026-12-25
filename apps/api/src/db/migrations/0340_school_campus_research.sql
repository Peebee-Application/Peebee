-- Fictional Campus research/dissertation supervision, no credentials or grades.
CREATE TABLE IF NOT EXISTS school_campus_research_plans(
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES edu_schools(id),environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL,registration_id TEXT NOT NULL REFERENCES school_campus_registrations(id),programme_id TEXT NOT NULL REFERENCES school_campus_programmes(id),
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),intake_id TEXT NOT NULL REFERENCES school_academic_calendar_intakes(id),
 student_role_id TEXT NOT NULL REFERENCES school_academic_account_roles(id),supervisor_role_id TEXT NOT NULL REFERENCES school_academic_account_roles(id),
 examiner_appointment_id TEXT NOT NULL REFERENCES school_staff_appointments(id),student_id TEXT NOT NULL,supervisor_id TEXT NOT NULL,examiner_id TEXT NOT NULL,
 coordinator_id TEXT NOT NULL,title TEXT NOT NULL CHECK(title GLOB 'DEMO-*'),milestones_json TEXT NOT NULL CHECK(json_valid(milestones_json) AND json_array_length(milestones_json) BETWEEN 1 AND 20),
 status TEXT NOT NULL CHECK(status IN('proposed','approved','rejected','withdrawn','completed')),revision INTEGER NOT NULL DEFAULT 1,
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(student_id!=supervisor_id AND student_id!=examiner_id AND student_id!=coordinator_id AND student_id!=owner_id AND supervisor_id!=examiner_id AND supervisor_id!=coordinator_id AND supervisor_id!=owner_id AND examiner_id!=coordinator_id AND examiner_id!=owner_id AND coordinator_id!=owner_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS school_campus_research_one ON school_campus_research_plans(registration_id) WHERE status IN('proposed','approved','completed');
CREATE TABLE IF NOT EXISTS school_campus_research_milestones(
 id TEXT PRIMARY KEY,plan_id TEXT NOT NULL REFERENCES school_campus_research_plans(id),position INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN('proposal','literature','methodology','analysis','draft','defence','final','other')),
 label TEXT NOT NULL,due_day TEXT NOT NULL,UNIQUE(plan_id,position)
);
CREATE TABLE IF NOT EXISTS school_campus_research_submissions(
 id TEXT PRIMARY KEY,plan_id TEXT NOT NULL REFERENCES school_campus_research_plans(id),milestone_id TEXT NOT NULL REFERENCES school_campus_research_milestones(id),
 student_id TEXT NOT NULL,request_id TEXT NOT NULL,attempt INTEGER NOT NULL CHECK(attempt>0),evidence_ref TEXT NOT NULL CHECK(evidence_ref GLOB 'DEMO-*'),
 reflection TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN('submitted','accepted','revision_requested')),
 revision INTEGER NOT NULL DEFAULT 1,submitted_at TEXT NOT NULL DEFAULT(datetime('now')),
 feedback TEXT,reviewed_by TEXT,reviewed_at TEXT,
 UNIQUE(plan_id,request_id),UNIQUE(milestone_id,attempt)
);
CREATE UNIQUE INDEX IF NOT EXISTS school_campus_research_pending ON school_campus_research_submissions(milestone_id) WHERE status='submitted';
CREATE TABLE IF NOT EXISTS school_campus_research_final_reviews(
 id TEXT PRIMARY KEY,plan_id TEXT NOT NULL REFERENCES school_campus_research_plans(id),plan_revision INTEGER NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN('completed','revision_requested')),target_submission_id TEXT REFERENCES school_campus_research_submissions(id),
 feedback TEXT NOT NULL,examiner_id TEXT NOT NULL,reviewed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(plan_id,plan_revision),CHECK((outcome='revision_requested')=(target_submission_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS school_campus_research_return_once ON school_campus_research_final_reviews(target_submission_id) WHERE target_submission_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS school_campus_research_audit(
 id TEXT PRIMARY KEY,plan_id TEXT NOT NULL,object_id TEXT NOT NULL,kind TEXT NOT NULL,revision INTEGER NOT NULL,action TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS campus_research_plan_initial BEFORE INSERT ON school_campus_research_plans WHEN NEW.status!='proposed' OR NEW.revision!=1 OR NEW.changed_by!=NEW.coordinator_id BEGIN SELECT RAISE(ABORT,'invalid research plan proposal'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_create AFTER INSERT ON school_campus_research_plans BEGIN
 INSERT INTO school_campus_research_milestones(id,plan_id,position,kind,label,due_day)
 SELECT json_extract(j.value,'$.id'),NEW.id,CAST(j.key AS INTEGER)+1,json_extract(j.value,'$.kind'),json_extract(j.value,'$.label'),json_extract(j.value,'$.dueDay') FROM json_each(NEW.milestones_json) j;
 INSERT INTO school_campus_research_audit(id,plan_id,object_id,kind,revision,action,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.id,'plan',1,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_scope BEFORE UPDATE OF school_id,environment,owner_id,registration_id,programme_id,admission_id,intake_id,student_role_id,supervisor_role_id,examiner_appointment_id,student_id,supervisor_id,examiner_id,coordinator_id,title,milestones_json ON school_campus_research_plans BEGIN SELECT RAISE(ABORT,'immutable research plan'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_transition BEFORE UPDATE ON school_campus_research_plans WHEN NEW.revision!=OLD.revision+1 OR NOT(
 (OLD.status='proposed' AND NEW.status IN('approved','rejected') AND NEW.changed_by=OLD.owner_id) OR
 (OLD.status='approved' AND NEW.status='withdrawn' AND NEW.changed_by=OLD.owner_id) OR
 (OLD.status='approved' AND NEW.status IN('approved','completed') AND NEW.changed_by=OLD.examiner_id AND EXISTS(SELECT 1 FROM school_campus_research_final_reviews f WHERE f.plan_id=OLD.id AND f.plan_revision=OLD.revision AND f.examiner_id=OLD.examiner_id AND f.outcome=CASE WHEN NEW.status='completed' THEN 'completed' ELSE 'revision_requested' END))
) BEGIN SELECT RAISE(ABORT,'invalid research plan transition'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_audit AFTER UPDATE OF revision ON school_campus_research_plans BEGIN
 INSERT INTO school_campus_research_audit(id,plan_id,object_id,kind,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.id,'plan',NEW.revision,CASE WHEN OLD.status=NEW.status THEN 'examiner_revision_requested' ELSE NEW.status END,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_initial BEFORE INSERT ON school_campus_research_submissions WHEN NEW.status!='submitted' OR NEW.revision!=1 OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL OR NEW.attempt!=COALESCE((SELECT MAX(q.attempt) FROM school_campus_research_submissions q WHERE q.milestone_id=NEW.milestone_id),0)+1 OR EXISTS(SELECT 1 FROM school_campus_research_submissions x WHERE x.milestone_id=NEW.milestone_id AND x.attempt=(SELECT MAX(y.attempt) FROM school_campus_research_submissions y WHERE y.milestone_id=NEW.milestone_id) AND (x.status='submitted' OR (x.status='accepted' AND NOT EXISTS(SELECT 1 FROM school_campus_research_final_reviews f WHERE f.target_submission_id=x.id)))) OR NOT EXISTS(SELECT 1 FROM school_campus_research_plans p JOIN school_campus_research_milestones m ON m.plan_id=p.id WHERE p.id=NEW.plan_id AND p.status='approved' AND p.student_id=NEW.student_id AND m.id=NEW.milestone_id) BEGIN SELECT RAISE(ABORT,'invalid research submission'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_scope BEFORE UPDATE OF plan_id,milestone_id,student_id,request_id,attempt,evidence_ref,reflection,submitted_at ON school_campus_research_submissions BEGIN SELECT RAISE(ABORT,'immutable submission evidence'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_review BEFORE UPDATE ON school_campus_research_submissions WHEN OLD.status!='submitted' OR NEW.status NOT IN('accepted','revision_requested') OR NEW.revision!=OLD.revision+1 OR NEW.reviewed_at IS NULL OR NEW.feedback IS NULL OR NOT EXISTS(SELECT 1 FROM school_campus_research_plans p WHERE p.id=OLD.plan_id AND p.status='approved' AND p.supervisor_id=NEW.reviewed_by) BEGIN SELECT RAISE(ABORT,'invalid independent supervision review'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_create AFTER INSERT ON school_campus_research_submissions BEGIN
 INSERT INTO school_campus_research_audit(id,plan_id,object_id,kind,revision,action,actor_id) VALUES(NEW.id||'-1',NEW.plan_id,NEW.id,'submission',1,'submitted',NEW.student_id);
END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_audit AFTER UPDATE ON school_campus_research_submissions BEGIN
 INSERT INTO school_campus_research_audit(id,plan_id,object_id,kind,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.plan_id,NEW.id,'submission',NEW.revision,NEW.status,NEW.reviewed_by);
END;
CREATE TRIGGER IF NOT EXISTS campus_research_final_gate BEFORE INSERT ON school_campus_research_final_reviews WHEN NOT EXISTS(
 SELECT 1 FROM school_campus_research_plans p WHERE p.id=NEW.plan_id AND p.status='approved' AND p.revision=NEW.plan_revision AND p.examiner_id=NEW.examiner_id
 AND (SELECT COUNT(*) FROM school_campus_research_milestones m WHERE m.plan_id=p.id)=json_array_length(p.milestones_json)
 AND NOT EXISTS(SELECT 1 FROM school_campus_research_milestones m WHERE m.plan_id=p.id AND NOT EXISTS(
 SELECT 1 FROM school_campus_research_submissions s WHERE s.milestone_id=m.id AND s.plan_id=p.id AND s.status='accepted'
 AND s.attempt=(SELECT MAX(q.attempt) FROM school_campus_research_submissions q WHERE q.milestone_id=m.id)
 AND NOT EXISTS(SELECT 1 FROM school_campus_research_final_reviews f WHERE f.target_submission_id=s.id)))
 AND (NEW.outcome='completed' OR EXISTS(SELECT 1 FROM school_campus_research_submissions s WHERE s.id=NEW.target_submission_id AND s.plan_id=p.id AND s.status='accepted' AND s.attempt=(SELECT MAX(q.attempt) FROM school_campus_research_submissions q WHERE q.milestone_id=s.milestone_id)))
) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS campus_research_final_record AFTER INSERT ON school_campus_research_final_reviews BEGIN
 UPDATE school_campus_research_plans SET status=CASE WHEN NEW.outcome='completed' THEN 'completed' ELSE 'approved' END,revision=revision+1,changed_by=NEW.examiner_id,changed_at=datetime('now') WHERE id=NEW.plan_id;
 INSERT INTO school_campus_research_audit(id,plan_id,object_id,kind,revision,action,actor_id) VALUES(NEW.id,NEW.plan_id,NEW.id,'final_review',NEW.plan_revision,NEW.outcome,NEW.examiner_id);
END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_no_delete BEFORE DELETE ON school_campus_research_plans BEGIN SELECT RAISE(ABORT,'immutable research plan'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_milestone_no_update BEFORE UPDATE ON school_campus_research_milestones BEGIN SELECT RAISE(ABORT,'immutable research milestone'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_milestone_no_delete BEFORE DELETE ON school_campus_research_milestones BEGIN SELECT RAISE(ABORT,'immutable research milestone'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_no_delete BEFORE DELETE ON school_campus_research_submissions BEGIN SELECT RAISE(ABORT,'immutable research evidence'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_final_no_update BEFORE UPDATE ON school_campus_research_final_reviews BEGIN SELECT RAISE(ABORT,'immutable examiner review'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_final_no_delete BEFORE DELETE ON school_campus_research_final_reviews BEGIN SELECT RAISE(ABORT,'immutable examiner review'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_audit_no_update BEFORE UPDATE ON school_campus_research_audit BEGIN SELECT RAISE(ABORT,'immutable research audit'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_audit_no_delete BEFORE DELETE ON school_campus_research_audit BEGIN SELECT RAISE(ABORT,'immutable research audit'); END;
