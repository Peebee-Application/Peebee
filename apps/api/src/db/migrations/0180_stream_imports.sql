-- Apply by hand. Imports remain disabled until this and video/Channels tables exist.
CREATE TABLE IF NOT EXISTS stream_bots (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  channel_id TEXT NOT NULL UNIQUE REFERENCES channels(id),
  gender TEXT NOT NULL CHECK (gender IN ('woman', 'man')),
  category TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS stream_import_sources (
  id TEXT NOT NULL,
  environment TEXT NOT NULL,
  next_check_at TEXT NOT NULL DEFAULT (datetime('now')),
  lease_token TEXT,
  lease_until TEXT,
  last_error TEXT,
  PRIMARY KEY (id, environment)
);
CREATE TABLE IF NOT EXISTS stream_import_jobs (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('youtube', 'tiktok')),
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
CREATE INDEX IF NOT EXISTS idx_stream_import_jobs_due ON stream_import_jobs(environment, status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_stream_import_jobs_bot ON stream_import_jobs(bot_id, created_at);

CREATE TABLE IF NOT EXISTS stream_import_searches (
  id TEXT PRIMARY KEY,
  query TEXT NOT NULL,
  platform TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'complete', 'failed')),
  results_json TEXT,
  error TEXT,
  lease_token TEXT,
  lease_until TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  environment TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_stream_import_searches_due ON stream_import_searches(environment, status, created_at);
