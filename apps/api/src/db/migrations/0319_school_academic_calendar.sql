-- Optional school-specific academic calendar and staggered intakes.
-- Keep existing free-text synthetic admissions available until separately enabled.
CREATE TABLE IF NOT EXISTS school_academic_calendar_policy (
 school_id TEXT PRIMARY KEY REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 required INTEGER NOT NULL CHECK(required IN (0,1)),
 revision INTEGER NOT NULL CHECK(revision>=1),
 changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE IF NOT EXISTS school_academic_calendar_intakes (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 stage TEXT NOT NULL CHECK(stage IN ('sprouts','foundations','academy','compass')),
 period_kind TEXT NOT NULL CHECK(period_kind IN ('care_cycle','term','semester','custom')),
 period_ref TEXT NOT NULL, intake_label TEXT NOT NULL,
 period_start TEXT NOT NULL, period_end TEXT NOT NULL,
 application_open TEXT NOT NULL, application_close TEXT NOT NULL, reporting_date TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,intake_label),
 CHECK(period_start<=period_end AND reporting_date BETWEEN period_start AND period_end AND application_open<=application_close AND application_close<=period_end),
 CHECK((stage='sprouts' AND period_kind IN ('care_cycle','custom')) OR (stage IN ('foundations','academy') AND period_kind IN ('term','custom')) OR (stage='compass' AND period_kind IN ('semester','term','custom')))
);
CREATE INDEX IF NOT EXISTS idx_school_calendar_period ON school_academic_calendar_intakes(school_id,environment,stage,period_ref);
CREATE TABLE IF NOT EXISTS school_academic_calendar_audit (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 object_id TEXT NOT NULL,revision INTEGER NOT NULL,action TEXT NOT NULL,actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_calendar_immutable_intake
 BEFORE UPDATE OF school_id,environment,stage,period_kind,period_ref,intake_label,period_start,period_end,application_open,application_close,reporting_date ON school_academic_calendar_intakes
BEGIN
 SELECT RAISE(ABORT,'immutable academic intake dates');
END;
CREATE TRIGGER IF NOT EXISTS school_calendar_consistent_period
 BEFORE INSERT ON school_academic_calendar_intakes
WHEN EXISTS(SELECT 1 FROM school_academic_calendar_intakes i WHERE i.school_id=NEW.school_id AND i.environment=NEW.environment AND i.stage=NEW.stage AND i.period_ref=NEW.period_ref AND (i.period_kind!=NEW.period_kind OR i.period_start!=NEW.period_start OR i.period_end!=NEW.period_end))
BEGIN
 SELECT RAISE(ABORT,'academic intake period dates conflict');
END;
CREATE TRIGGER IF NOT EXISTS school_calendar_intake_created AFTER INSERT ON school_academic_calendar_intakes
BEGIN
 INSERT INTO school_academic_calendar_audit(id,school_id,environment,object_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.id,NEW.revision,'created',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_calendar_intake_status AFTER UPDATE OF revision ON school_academic_calendar_intakes WHEN OLD.revision!=NEW.revision
BEGIN
 INSERT INTO school_academic_calendar_audit(id,school_id,environment,object_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
