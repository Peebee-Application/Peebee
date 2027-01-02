-- Migration 0386: Peebee Learn Video-to-Course & Dual-Provider Media Architecture.
-- Additive only. Apply by hand to D1 before enabling Video-to-Course features.
-- All API code guards reads/writes with hasTable()/hasColumn()/hasColumns() and
-- defaults every switch off until this migration is applied.

CREATE TABLE IF NOT EXISTS learn_video_assets (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  course_id TEXT REFERENCES learn_courses(id) ON DELETE SET NULL,
  provider TEXT NOT NULL CHECK (provider IN ('cloudflare_stream', 'cloudinary', 'youtube_embed')),
  provider_asset_id TEXT NOT NULL,
  access_mode TEXT NOT NULL DEFAULT 'public' CHECK (access_mode IN ('public', 'signed_private')),
  title TEXT,
  status TEXT NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'processing', 'transcribing', 'ready', 'failed', 'deleted')),
  duration_seconds REAL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  poster_url TEXT,
  hls_url TEXT,
  mp4_url TEXT,
  transcript_r2_key TEXT,
  transcript_status TEXT NOT NULL DEFAULT 'pending' CHECK (transcript_status IN ('pending', 'processing', 'ready', 'failed')),
  transcript_language TEXT,
  rights_confirmed INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_video_upload_sessions (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES learn_video_assets(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  access_mode TEXT NOT NULL DEFAULT 'public' CHECK (access_mode IN ('public', 'signed_private')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'aborted', 'expired')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_video_jobs (
  id TEXT PRIMARY KEY,
  course_id TEXT,
  user_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('multi_video', 'single_long', 'youtube_embed')),
  asset_ids_json TEXT NOT NULL,
  options_json TEXT NOT NULL DEFAULT '{}',
  stage TEXT NOT NULL DEFAULT 'queued',
  progress_pct INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  running_lock_until TEXT,
  error_message TEXT,
  stage_log_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Virtual chaptering pointers on learn_lessons (one video asset, multiple lesson ranges).
ALTER TABLE learn_lessons ADD COLUMN source_asset_id TEXT;
ALTER TABLE learn_lessons ADD COLUMN start_seconds REAL;
ALTER TABLE learn_lessons ADD COLUMN end_seconds REAL;
ALTER TABLE learn_lessons ADD COLUMN transcript_slice_json TEXT;

CREATE INDEX IF NOT EXISTS idx_learn_video_assets_owner ON learn_video_assets(owner_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_learn_video_assets_provider ON learn_video_assets(provider, status);
CREATE INDEX IF NOT EXISTS idx_learn_video_upload_sessions_asset ON learn_video_upload_sessions(asset_id, status);
CREATE INDEX IF NOT EXISTS idx_learn_video_jobs_queue ON learn_video_jobs(status, running_lock_until, created_at);
CREATE INDEX IF NOT EXISTS idx_learn_lessons_source_asset ON learn_lessons(source_asset_id);
