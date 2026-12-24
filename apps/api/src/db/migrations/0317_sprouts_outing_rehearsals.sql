-- One-child synthetic outing rehearsal. Not a transport dispatch or real child release.
CREATE TABLE IF NOT EXISTS sprouts_outing_rehearsals(
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),destination_ref TEXT NOT NULL CHECK(destination_ref GLOB 'DEMO-*'),
 opened_by TEXT NOT NULL,escort_member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),responsibility_revision INTEGER NOT NULL,
 guardian_link_id TEXT REFERENCES sprouts_guardians(id),
 status TEXT NOT NULL CHECK(status IN ('proposed','consented','outbound','returned','completed','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1,consent_revoked INTEGER NOT NULL DEFAULT 0 CHECK(consent_revoked IN (0,1)),
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_one_open_outing ON sprouts_outing_rehearsals(visit_id) WHERE status IN ('proposed','consented','outbound','returned');
CREATE TABLE IF NOT EXISTS sprouts_outing_events(
 outing_id TEXT NOT NULL REFERENCES sprouts_outing_rehearsals(id),revision INTEGER NOT NULL,status TEXT NOT NULL,
 actor_id TEXT NOT NULL,consent_revoked INTEGER NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now')),PRIMARY KEY(outing_id,revision)
);
CREATE TRIGGER IF NOT EXISTS sprouts_outing_created AFTER INSERT ON sprouts_outing_rehearsals BEGIN
 INSERT INTO sprouts_outing_events(outing_id,revision,status,actor_id,consent_revoked) VALUES(NEW.id,NEW.revision,NEW.status,NEW.changed_by,NEW.consent_revoked);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_changed AFTER UPDATE OF revision ON sprouts_outing_rehearsals BEGIN
 INSERT INTO sprouts_outing_events(outing_id,revision,status,actor_id,consent_revoked) VALUES(NEW.id,NEW.revision,NEW.status,NEW.changed_by,NEW.consent_revoked);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_scope BEFORE UPDATE OF id,school_id,environment,visit_id,destination_ref,opened_by,escort_member_id,responsibility_revision ON sprouts_outing_rehearsals BEGIN SELECT RAISE(ABORT,'immutable outing scope'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_transition BEFORE UPDATE ON sprouts_outing_rehearsals
 WHEN NEW.revision!=OLD.revision+1 OR (OLD.guardian_link_id IS NOT NULL AND NEW.guardian_link_id IS NOT OLD.guardian_link_id) OR (NEW.status IN ('consented','outbound','returned','completed') AND NEW.guardian_link_id IS NULL) OR NOT ((OLD.status='proposed' AND NEW.status IN ('consented','cancelled')) OR (OLD.status='consented' AND NEW.status IN ('outbound','cancelled')) OR (OLD.status='outbound' AND NEW.status='returned') OR (OLD.status='outbound' AND NEW.status='outbound' AND OLD.consent_revoked=0 AND NEW.consent_revoked=1) OR (OLD.status='returned' AND NEW.status='completed'))
 BEGIN SELECT RAISE(ABORT,'invalid outing transition'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_pickup_block BEFORE UPDATE OF state ON sprouts_care_visits
 WHEN NEW.state='released' AND EXISTS(SELECT 1 FROM sprouts_outing_rehearsals o WHERE o.visit_id=OLD.id AND o.school_id=OLD.school_id AND o.environment=OLD.environment AND o.status IN ('outbound','returned'))
 BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_no_delete BEFORE DELETE ON sprouts_outing_rehearsals BEGIN SELECT RAISE(ABORT,'immutable outing history'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_event_no_update BEFORE UPDATE ON sprouts_outing_events BEGIN SELECT RAISE(ABORT,'immutable outing event'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_event_no_delete BEFORE DELETE ON sprouts_outing_events BEGIN SELECT RAISE(ABORT,'immutable outing event'); END;

CREATE TRIGGER IF NOT EXISTS sprouts_outing_drill_block BEFORE UPDATE OF status ON sprouts_roll_call_drills
 WHEN NEW.status='completed' AND EXISTS(SELECT 1 FROM sprouts_roll_call_roster q JOIN sprouts_outing_rehearsals o ON o.visit_id=q.visit_id AND o.school_id=OLD.school_id AND o.environment=OLD.environment WHERE q.drill_id=OLD.id AND o.status IN ('outbound','returned'))
 BEGIN SELECT RAISE(IGNORE); END;
