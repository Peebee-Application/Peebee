-- Synthetic Sprouts safety workflow. Never real child release. Uganda pilot only.
CREATE TABLE IF NOT EXISTS sprouts_guardians (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, learner_ref TEXT NOT NULL CHECK(learner_ref GLOB 'DEMO-*'),
 environment TEXT NOT NULL CHECK(environment='sandbox'), guardian_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('invited','accepted','verified','revoked')),
 invited_by TEXT NOT NULL, invited_at TEXT NOT NULL DEFAULT(datetime('now')),
 accepted_at TEXT, verified_by TEXT, verified_at TEXT,
 UNIQUE(school_id,environment,learner_ref,guardian_id)
);
CREATE INDEX IF NOT EXISTS idx_sprouts_guardian_account ON sprouts_guardians(guardian_id,environment,status);
CREATE TABLE IF NOT EXISTS sprouts_collectors (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, learner_ref TEXT NOT NULL CHECK(learner_ref GLOB 'DEMO-*'),
 environment TEXT NOT NULL CHECK(environment='sandbox'), guardian_link_id TEXT NOT NULL REFERENCES sprouts_guardians(id),
 collector_ref TEXT NOT NULL CHECK(collector_ref GLOB 'DEMO-*'),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','revoked')),
 proposed_at TEXT NOT NULL DEFAULT(datetime('now')), approved_by TEXT, approved_at TEXT, approved_day TEXT,
 UNIQUE(school_id,learner_ref,environment,collector_ref)
);
CREATE TABLE IF NOT EXISTS sprouts_care_visits (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, learner_ref TEXT NOT NULL CHECK(learner_ref GLOB 'DEMO-*'),
 environment TEXT NOT NULL CHECK(environment='sandbox'), care_day TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('in_care','held','released')),
 dropoff_ref TEXT NOT NULL CHECK(dropoff_ref GLOB 'DEMO-*'), received_by TEXT NOT NULL,
 received_at TEXT NOT NULL DEFAULT(datetime('now')), held_by TEXT, held_at TEXT, hold_reason TEXT, pickup_authorization_id TEXT, released_by TEXT, released_at TEXT,
 UNIQUE(school_id,learner_ref,environment,care_day),
 CHECK((state='released' AND pickup_authorization_id IS NOT NULL AND released_by IS NOT NULL AND released_at IS NOT NULL) OR state!='released')
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_open_care ON sprouts_care_visits(school_id,learner_ref,environment) WHERE state IN ('in_care','held');
CREATE TABLE IF NOT EXISTS sprouts_pickup_authorizations (
 id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id), school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'), guardian_link_id TEXT NOT NULL REFERENCES sprouts_guardians(id),
 collector_id TEXT NOT NULL REFERENCES sprouts_collectors(id),
 pass_hash TEXT NOT NULL UNIQUE, authorized_at TEXT NOT NULL DEFAULT(datetime('now')), approved_day TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('authorized','revoked','consumed')),
 consumed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_one_pickup ON sprouts_pickup_authorizations(visit_id) WHERE status='authorized';
CREATE TABLE IF NOT EXISTS sprouts_care_events (
 id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 kind TEXT NOT NULL CHECK(kind IN ('arrival','hold','release','meal','nap','hydration','hygiene','activity','observation')),
 actor_id TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sprouts_events_visit ON sprouts_care_events(visit_id,occurred_at);
CREATE TABLE IF NOT EXISTS sprouts_safety_events (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, learner_ref TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'), object_kind TEXT NOT NULL, object_id TEXT NOT NULL,
 kind TEXT NOT NULL, actor_id TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS sprouts_record_arrival AFTER INSERT ON sprouts_care_visits
BEGIN
 INSERT INTO sprouts_care_events(id,visit_id,school_id,environment,kind,actor_id) VALUES(NEW.id||'-arrival',NEW.id,NEW.school_id,NEW.environment,'arrival',NEW.received_by);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_record_release AFTER UPDATE OF state ON sprouts_care_visits
WHEN NEW.state='released' AND OLD.state='in_care'
BEGIN
 UPDATE sprouts_pickup_authorizations SET status='consumed',consumed_at=datetime('now') WHERE id=NEW.pickup_authorization_id AND status='authorized';
 INSERT INTO sprouts_care_events(id,visit_id,school_id,environment,kind,actor_id) VALUES(NEW.id||'-release',NEW.id,NEW.school_id,NEW.environment,'release',NEW.released_by);
END;

CREATE TRIGGER IF NOT EXISTS sprouts_record_hold AFTER UPDATE OF state ON sprouts_care_visits
WHEN NEW.state='held' AND OLD.state='in_care'
BEGIN
 INSERT INTO sprouts_care_events(id,visit_id,school_id,environment,kind,actor_id,note) VALUES(NEW.id||'-hold',NEW.id,NEW.school_id,NEW.environment,'hold',NEW.held_by,COALESCE(NEW.hold_reason,'safety_concern'));
END;
