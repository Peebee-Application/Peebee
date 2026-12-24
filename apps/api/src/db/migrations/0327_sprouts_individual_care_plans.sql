-- Fictional guardian-declared care needs, independently reviewed before staff acknowledge.
CREATE TABLE IF NOT EXISTS sprouts_individual_care_plans (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),learner_ref TEXT NOT NULL CHECK(learner_ref GLOB 'DEMO-*'),
 owner_id TEXT NOT NULL,guardian_link_id TEXT NOT NULL REFERENCES sprouts_guardians(id),version INTEGER NOT NULL CHECK(version>=1),
 request_id TEXT NOT NULL,content_json TEXT NOT NULL CHECK(json_valid(content_json)),status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected')),
 proposed_by TEXT NOT NULL,proposed_at TEXT NOT NULL DEFAULT(datetime('now')),reviewed_by TEXT,reviewed_at TEXT,
 CHECK((status='proposed' AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (status IN ('approved','rejected') AND reviewed_by IS NOT NULL AND reviewed_by!=proposed_by AND reviewed_at IS NOT NULL)),
 UNIQUE(school_id,environment,owner_id,learner_ref,version),UNIQUE(school_id,environment,guardian_link_id,request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_care_plan_pending ON sprouts_individual_care_plans(school_id,environment,owner_id,learner_ref) WHERE status='proposed';
CREATE TABLE IF NOT EXISTS sprouts_care_plan_acknowledgments (
 id TEXT PRIMARY KEY,plan_id TEXT NOT NULL REFERENCES sprouts_individual_care_plans(id),visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),
 school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),member_id TEXT NOT NULL,responsibility_revision INTEGER NOT NULL,
 acknowledged_by TEXT NOT NULL,acknowledged_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(plan_id,visit_id,member_id,responsibility_revision)
);
CREATE TRIGGER IF NOT EXISTS sprouts_care_plan_scope BEFORE UPDATE OF school_id,environment,learner_ref,owner_id,guardian_link_id,version,request_id,content_json,proposed_by,proposed_at ON sprouts_individual_care_plans BEGIN SELECT RAISE(ABORT,'immutable care plan proposal'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_care_plan_review_once BEFORE UPDATE OF status,reviewed_by,reviewed_at ON sprouts_individual_care_plans WHEN OLD.status!='proposed' OR NEW.status='proposed' BEGIN SELECT RAISE(ABORT,'care plan already reviewed'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_care_plan_no_delete BEFORE DELETE ON sprouts_individual_care_plans BEGIN SELECT RAISE(ABORT,'immutable care plan audit'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_care_plan_ack_immutable BEFORE UPDATE ON sprouts_care_plan_acknowledgments BEGIN SELECT RAISE(ABORT,'immutable care plan acknowledgement'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_care_plan_ack_no_delete BEFORE DELETE ON sprouts_care_plan_acknowledgments BEGIN SELECT RAISE(ABORT,'immutable care plan acknowledgement'); END;
