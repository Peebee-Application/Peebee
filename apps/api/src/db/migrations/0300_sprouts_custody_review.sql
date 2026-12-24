-- Synthetic safety review only; never a legal custody determination.
CREATE TABLE IF NOT EXISTS sprouts_custody_cases (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL,
 learner_ref TEXT NOT NULL CHECK(learner_ref GLOB 'DEMO-*'),
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 reason TEXT NOT NULL CHECK(reason IN ('custody_conflict','suspected_coercion','authority_uncertain')),
 status TEXT NOT NULL CHECK(status IN ('open','review_requested','cleared')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 opened_by TEXT NOT NULL,
 opened_at TEXT NOT NULL DEFAULT(datetime('now')),
 requested_by TEXT,
 requested_at TEXT,
 reviewed_by TEXT,
 reviewed_at TEXT,
 decision_by TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_one_custody_case ON sprouts_custody_cases(school_id,learner_ref,environment) WHERE status IN ('open','review_requested');
CREATE TABLE IF NOT EXISTS sprouts_custody_audit (
 id TEXT PRIMARY KEY,
 case_id TEXT NOT NULL REFERENCES sprouts_custody_cases(id),
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 status TEXT NOT NULL CHECK(status IN ('open','review_requested','cleared')),
 revision INTEGER NOT NULL,
 actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
-- Revoke pre-existing passes atomically with the opening of a restriction.
-- No care visit or historical guardian/collector relationship is erased.
CREATE TRIGGER IF NOT EXISTS sprouts_custody_open AFTER INSERT ON sprouts_custody_cases
BEGIN
 UPDATE sprouts_pickup_authorizations SET status='revoked'
 WHERE school_id=NEW.school_id AND environment=NEW.environment AND status='authorized'
 AND visit_id IN(SELECT id FROM sprouts_care_visits WHERE school_id=NEW.school_id AND learner_ref=NEW.learner_ref AND environment=NEW.environment);
 INSERT INTO sprouts_custody_audit(id,case_id,school_id,environment,status,revision,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.revision,NEW.decision_by);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_custody_review_audit AFTER UPDATE OF revision ON sprouts_custody_cases
WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO sprouts_custody_audit(id,case_id,school_id,environment,status,revision,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.revision,NEW.decision_by);
END;
-- Database-level rails also protect a stale worker during the schema-cache rollout.
-- IGNORE produces zero affected rows so the existing endpoint fails closed.
CREATE TRIGGER IF NOT EXISTS sprouts_custody_block_pass BEFORE INSERT ON sprouts_pickup_authorizations
WHEN NEW.environment='sandbox' AND NEW.status='authorized'
AND EXISTS(SELECT 1 FROM sprouts_care_visits v JOIN sprouts_custody_cases k
 ON k.school_id=v.school_id AND k.learner_ref=v.learner_ref AND k.environment=v.environment
 WHERE v.id=NEW.visit_id AND v.school_id=NEW.school_id AND v.environment=NEW.environment AND k.status IN ('open','review_requested'))
BEGIN
 SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_custody_block_release BEFORE UPDATE OF state ON sprouts_care_visits
WHEN NEW.environment='sandbox' AND NEW.state='released' AND OLD.state!='released'
AND EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=NEW.school_id AND k.learner_ref=NEW.learner_ref AND k.environment=NEW.environment AND k.status IN ('open','review_requested'))
BEGIN
 SELECT RAISE(IGNORE);
END;
