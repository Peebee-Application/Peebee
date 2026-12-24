-- Clarion Petitions: functional follow-up (comment policy, comment moderation, and signature milestones).
-- Safe to apply before or after code: API checks hasColumn() before reading/writing new columns.

ALTER TABLE clarion_petitions ADD COLUMN comment_policy TEXT NOT NULL DEFAULT 'signers' CHECK (comment_policy IN ('signers','anyone','off'));
ALTER TABLE clarion_petitions ADD COLUMN milestones_json TEXT;

ALTER TABLE clarion_comments ADD COLUMN hidden_at TEXT;
ALTER TABLE clarion_comments ADD COLUMN hidden_by_user_id TEXT;
ALTER TABLE clarion_comments ADD COLUMN report_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE clarion_comments ADD COLUMN last_reported_at TEXT;
