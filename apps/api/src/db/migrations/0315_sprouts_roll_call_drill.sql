-- Synthetic drills only. Opening a drill atomically captures every active care visit.
CREATE TABLE IF NOT EXISTS sprouts_roll_call_drills(
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment='sandbox'),opened_by TEXT NOT NULL,
 request_id TEXT NOT NULL,opened_at TEXT NOT NULL DEFAULT(datetime('now')),
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','completed','abandoned')),
 closed_by TEXT,closed_at TEXT,UNIQUE(school_id,environment,request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_open_drill ON sprouts_roll_call_drills(school_id,environment) WHERE status='open';
CREATE TABLE IF NOT EXISTS sprouts_roll_call_roster(
 drill_id TEXT NOT NULL REFERENCES sprouts_roll_call_drills(id),visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),
 learner_ref TEXT NOT NULL,PRIMARY KEY(drill_id,visit_id)
);
CREATE TRIGGER IF NOT EXISTS sprouts_drill_snapshot AFTER INSERT ON sprouts_roll_call_drills
 BEGIN INSERT INTO sprouts_roll_call_roster(drill_id,visit_id,learner_ref)
 SELECT NEW.id,v.id,v.learner_ref FROM sprouts_care_visits v WHERE v.school_id=NEW.school_id AND v.environment=NEW.environment AND v.state IN ('in_care','held'); END;
CREATE TABLE IF NOT EXISTS sprouts_roll_call_checks(
 drill_id TEXT NOT NULL,visit_id TEXT NOT NULL,member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),
 responsibility_revision INTEGER NOT NULL,checked_by TEXT NOT NULL,
 checked_at TEXT NOT NULL DEFAULT(datetime('now')),PRIMARY KEY(drill_id,visit_id),
 FOREIGN KEY(drill_id,visit_id) REFERENCES sprouts_roll_call_roster(drill_id,visit_id)
);
CREATE TRIGGER IF NOT EXISTS sprouts_drill_roster_immutable BEFORE UPDATE ON sprouts_roll_call_roster BEGIN SELECT RAISE(ABORT,'immutable drill roster'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_drill_roster_no_delete BEFORE DELETE ON sprouts_roll_call_roster BEGIN SELECT RAISE(ABORT,'immutable drill roster'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_drill_check_immutable BEFORE UPDATE ON sprouts_roll_call_checks BEGIN SELECT RAISE(ABORT,'immutable roll call check'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_drill_check_no_delete BEFORE DELETE ON sprouts_roll_call_checks BEGIN SELECT RAISE(ABORT,'immutable roll call check'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_drill_no_delete BEFORE DELETE ON sprouts_roll_call_drills BEGIN SELECT RAISE(ABORT,'immutable drill'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_drill_transition BEFORE UPDATE ON sprouts_roll_call_drills
 WHEN OLD.status!='open' OR NEW.status='open' OR NEW.id!=OLD.id OR NEW.school_id!=OLD.school_id OR NEW.environment!=OLD.environment OR NEW.opened_by!=OLD.opened_by OR NEW.request_id!=OLD.request_id OR NEW.opened_at!=OLD.opened_at OR NEW.closed_by IS NULL OR NEW.closed_at IS NULL
 BEGIN SELECT RAISE(ABORT,'invalid drill transition'); END;
