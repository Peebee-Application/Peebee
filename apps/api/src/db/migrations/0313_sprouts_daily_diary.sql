-- Structured synthetic routine observations, separate from confidential safeguarding/medical records.
CREATE TABLE IF NOT EXISTS sprouts_daily_diary (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),
 request_id TEXT NOT NULL, member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),
 responsibility_revision INTEGER NOT NULL, room_id TEXT NOT NULL REFERENCES sprouts_rooms(id),
 category TEXT NOT NULL, outcome TEXT NOT NULL, recorded_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,request_id),
 CHECK((category='meal' AND outcome IN ('all','some','declined')) OR
       (category='hydration' AND outcome IN ('offered','drank','declined')) OR
       (category='nap' AND outcome IN ('started','ended','rested')) OR
       (category='hygiene' AND outcome IN ('completed','assisted')) OR
       (category='activity' AND outcome IN ('participated','observed','adapted')))
);
CREATE TABLE IF NOT EXISTS sprouts_daily_diary_corrections (
 entry_id TEXT PRIMARY KEY REFERENCES sprouts_daily_diary(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL, reason TEXT NOT NULL CHECK(reason IN ('entry_error','duplicate','wrong_routine')),
 corrected_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS sprouts_diary_immutable BEFORE UPDATE ON sprouts_daily_diary BEGIN
 SELECT RAISE(ABORT,'immutable care observation');
END;
CREATE TRIGGER IF NOT EXISTS sprouts_diary_no_delete BEFORE DELETE ON sprouts_daily_diary BEGIN
 SELECT RAISE(ABORT,'immutable care observation');
END;
CREATE TRIGGER IF NOT EXISTS sprouts_diary_correction_immutable BEFORE UPDATE ON sprouts_daily_diary_corrections BEGIN
 SELECT RAISE(ABORT,'immutable care correction');
END;
CREATE TRIGGER IF NOT EXISTS sprouts_diary_correction_no_delete BEFORE DELETE ON sprouts_daily_diary_corrections BEGIN
 SELECT RAISE(ABORT,'immutable care correction');
END;
CREATE INDEX IF NOT EXISTS idx_sprouts_daily_diary_visit ON sprouts_daily_diary(visit_id,recorded_at);
