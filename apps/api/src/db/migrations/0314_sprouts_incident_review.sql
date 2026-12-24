-- Synthetic in-app care concern workflow. No emergency calls, diagnosis or medication.
CREATE TABLE IF NOT EXISTS sprouts_incident_reports (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id), request_id TEXT NOT NULL,
 member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id), responsibility_revision INTEGER NOT NULL,
 room_id TEXT NOT NULL REFERENCES sprouts_rooms(id), reported_by TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('injury_observed','unwell_observed','environment_concern','confidential_safeguarding')),
 priority TEXT NOT NULL CHECK(priority IN ('attention','immediate_attention')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,request_id)
);
CREATE TABLE IF NOT EXISTS sprouts_incident_reviews (
 report_id TEXT PRIMARY KEY REFERENCES sprouts_incident_reports(id), school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'),reviewed_by TEXT NOT NULL,
 family_notice INTEGER NOT NULL CHECK(family_notice IN (0,1)), reviewed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE IF NOT EXISTS sprouts_incident_followups (
 report_id TEXT PRIMARY KEY REFERENCES sprouts_incident_reviews(report_id),school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'),completed_by TEXT NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('followup_documented','school_procedure_completed')),
 completed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS sprouts_incident_no_public_safeguarding BEFORE INSERT ON sprouts_incident_reviews
 WHEN NEW.family_notice=1 AND EXISTS(SELECT 1 FROM sprouts_incident_reports d WHERE d.id=NEW.report_id AND d.category='confidential_safeguarding')
 BEGIN SELECT RAISE(ABORT,'confidential safeguarding'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_report_immutable BEFORE UPDATE ON sprouts_incident_reports BEGIN SELECT RAISE(ABORT,'immutable concern'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_report_delete BEFORE DELETE ON sprouts_incident_reports BEGIN SELECT RAISE(ABORT,'immutable concern'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_review_immutable BEFORE UPDATE ON sprouts_incident_reviews BEGIN SELECT RAISE(ABORT,'immutable review'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_review_delete BEFORE DELETE ON sprouts_incident_reviews BEGIN SELECT RAISE(ABORT,'immutable review'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_followup_immutable BEFORE UPDATE ON sprouts_incident_followups BEGIN SELECT RAISE(ABORT,'immutable follow-up'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_followup_delete BEFORE DELETE ON sprouts_incident_followups BEGIN SELECT RAISE(ABORT,'immutable follow-up'); END;
CREATE INDEX IF NOT EXISTS idx_sprouts_incident_school ON sprouts_incident_reports(school_id,created_at);
