-- Historic synthetic interim summaries; never institutional certificates or promotion decisions.
CREATE TABLE IF NOT EXISTS school_interim_reports(
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),
 stage TEXT NOT NULL CHECK(stage IN ('foundations','academy','compass')),
 term_label TEXT NOT NULL,admission_revision INTEGER NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 issued_by TEXT NOT NULL,issued_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,admission_id,version),
 UNIQUE(school_id,environment,admission_id,admission_revision,snapshot_json)
);
CREATE TRIGGER IF NOT EXISTS school_interim_report_immutable BEFORE UPDATE ON school_interim_reports BEGIN SELECT RAISE(ABORT,'immutable interim report'); END;
CREATE TRIGGER IF NOT EXISTS school_interim_report_no_delete BEFORE DELETE ON school_interim_reports BEGIN SELECT RAISE(ABORT,'immutable interim report'); END;
