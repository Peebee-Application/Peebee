-- Apply manually using the reviewed migration workflow. D1 executes this file atomically.
-- Copy every existing job and retain uniqueness, leases, ownership and indexes.
CREATE TABLE stream_import_jobs_social (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('youtube', 'tiktok', 'x', 'instagram', 'facebook')),
  external_id TEXT NOT NULL,
  original_url TEXT NOT NULL,
  title TEXT NOT NULL,
  creator TEXT NOT NULL DEFAULT '',
  bot_id TEXT NOT NULL REFERENCES stream_bots(user_id),
  asset_id TEXT,
  post_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'complete', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL DEFAULT (datetime('now')),
  lease_token TEXT,
  lease_until TEXT,
  error TEXT,
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (platform, external_id, environment)
);
INSERT INTO stream_import_jobs_social (id, source_id, source_url, platform, external_id, original_url, title, creator, bot_id, asset_id, post_id, status, attempts, next_attempt_at, lease_token, lease_until, error, environment, created_at, updated_at) SELECT id, source_id, source_url, platform, external_id, original_url, title, creator, bot_id, asset_id, post_id, status, attempts, next_attempt_at, lease_token, lease_until, error, environment, created_at, updated_at FROM stream_import_jobs;
DROP TABLE stream_import_jobs;
ALTER TABLE stream_import_jobs_social RENAME TO stream_import_jobs;
CREATE INDEX IF NOT EXISTS idx_stream_import_jobs_due ON stream_import_jobs(environment, status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_stream_import_jobs_bot ON stream_import_jobs(bot_id, created_at);

