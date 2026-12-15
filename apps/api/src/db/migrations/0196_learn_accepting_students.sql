-- Learn provider availability: whether a school takes new students (the shared Provider Online / Offline toggle).
-- Separate from status, which only Peebee staff change (active / suspended). Existing students keep their access;
-- paused schools drop out of the learner catalogue and refuse new enrolments, bundles and school passes.
-- Hand-applied: the API treats a missing column as "accepting".
ALTER TABLE edu_schools ADD COLUMN accepting_students INTEGER NOT NULL DEFAULT 1;
