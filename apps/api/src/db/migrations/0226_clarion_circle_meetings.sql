-- 0226: Live Clarion Circles & Private Audio Meetings
-- Forward-safe additive migration; applied manually to D1.
-- All API routes guard access with hasTable('clarion_circle_meetings').

CREATE TABLE IF NOT EXISTS clarion_circles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  meeting_cadence TEXT,
  timezone TEXT NOT NULL DEFAULT 'Africa/Kampala',
  created_by TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_circles_status ON clarion_circles(status, created_at DESC);

CREATE TABLE IF NOT EXISTS clarion_circle_members (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed', 'left')),
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  removed_at TEXT,
  removed_by TEXT REFERENCES users(id),
  UNIQUE (circle_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_clarion_circle_members_user ON clarion_circle_members(user_id, status);
CREATE INDEX IF NOT EXISTS idx_clarion_circle_members_circle ON clarion_circle_members(circle_id, status, role);

CREATE TABLE IF NOT EXISTS clarion_circle_meetings (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  agenda_json TEXT NOT NULL DEFAULT '[]',
  scheduled_start_at TEXT NOT NULL,
  scheduled_end_at TEXT,
  timezone TEXT NOT NULL DEFAULT 'Africa/Kampala',
  auto_start INTEGER NOT NULL DEFAULT 0 CHECK (auto_start IN (0, 1)),
  designated_host_user_id TEXT REFERENCES users(id),
  active_host_user_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'active', 'concluded', 'cancelled')),
  schedule_version INTEGER NOT NULL DEFAULT 1,
  room_secret TEXT NOT NULL,
  room_revoked_at TEXT,
  started_at TEXT,
  started_by TEXT,
  ended_at TEXT,
  ended_by TEXT,
  cancelled_at TEXT,
  cancelled_by TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_circle_meetings_circle_status
  ON clarion_circle_meetings(circle_id, status, scheduled_start_at DESC);
CREATE INDEX IF NOT EXISTS idx_clarion_circle_meetings_sched
  ON clarion_circle_meetings(status, scheduled_start_at);

CREATE TABLE IF NOT EXISTS clarion_circle_meeting_hosts (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES clarion_circle_meetings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  granted_by TEXT NOT NULL REFERENCES users(id),
  granted_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  revoked_by TEXT REFERENCES users(id),
  UNIQUE (meeting_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_clarion_meeting_hosts_active
  ON clarion_circle_meeting_hosts(meeting_id, revoked_at);

CREATE TABLE IF NOT EXISTS clarion_circle_meeting_participants (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES clarion_circle_meetings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  join_mode TEXT NOT NULL DEFAULT 'participate' CHECK (join_mode IN ('participate', 'listen')),
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'reconnecting', 'left')),
  is_muted INTEGER NOT NULL DEFAULT 1 CHECK (is_muted IN (0, 1)),
  is_speaking INTEGER NOT NULL DEFAULT 0 CHECK (is_speaking IN (0, 1)),
  mute_enforced_at TEXT,
  mute_enforced_by TEXT REFERENCES users(id),
  jitsi_participant_id TEXT,
  first_joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  left_at TEXT,
  UNIQUE (meeting_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_clarion_meeting_participants_status
  ON clarion_circle_meeting_participants(meeting_id, status, last_seen_at);

CREATE TABLE IF NOT EXISTS clarion_circle_meeting_messages (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES clarion_circle_meetings(id) ON DELETE CASCADE,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id) ON DELETE CASCADE,
  author_user_id TEXT NOT NULL REFERENCES users(id),
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_meeting_messages_meeting
  ON clarion_circle_meeting_messages(meeting_id, created_at ASC);

CREATE TABLE IF NOT EXISTS clarion_circle_meeting_agenda_comments (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES clarion_circle_meetings(id) ON DELETE CASCADE,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id) ON DELETE CASCADE,
  agenda_item_id TEXT NOT NULL,
  author_user_id TEXT NOT NULL REFERENCES users(id),
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_meeting_agenda_comments
  ON clarion_circle_meeting_agenda_comments(meeting_id, agenda_item_id, created_at ASC);

CREATE TABLE IF NOT EXISTS clarion_circle_meeting_minutes (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL UNIQUE REFERENCES clarion_circle_meetings(id) ON DELETE CASCADE,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id) ON DELETE CASCADE,
  summary TEXT NOT NULL DEFAULT '',
  key_takeaways_json TEXT NOT NULL DEFAULT '[]',
  decisions_json TEXT NOT NULL DEFAULT '[]',
  follow_ups_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at TEXT,
  published_by TEXT REFERENCES users(id),
  published_by_name TEXT,
  updated_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_meeting_minutes_circle
  ON clarion_circle_meeting_minutes(circle_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS clarion_circle_meeting_reminders (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES clarion_circle_meetings(id) ON DELETE CASCADE,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id) ON DELETE CASCADE,
  schedule_version INTEGER NOT NULL,
  recipient_user_id TEXT NOT NULL REFERENCES users(id),
  offset_minutes INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  scheduled_for TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('push', 'in_app')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'queued', 'dispatched', 'failed', 'skipped', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TEXT,
  dispatched_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_meeting_reminders_due
  ON clarion_circle_meeting_reminders(status, scheduled_for);
CREATE INDEX IF NOT EXISTS idx_clarion_meeting_reminders_meeting
  ON clarion_circle_meeting_reminders(meeting_id, schedule_version, status);
CREATE INDEX IF NOT EXISTS idx_clarion_meeting_reminders_recipient
  ON clarion_circle_meeting_reminders(recipient_user_id, channel, status, dispatched_at DESC);

CREATE TABLE IF NOT EXISTS clarion_circle_meeting_audit (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id) ON DELETE CASCADE,
  meeting_id TEXT REFERENCES clarion_circle_meetings(id) ON DELETE CASCADE,
  actor_user_id TEXT,
  actor_name TEXT,
  action TEXT NOT NULL,
  target_user_id TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_meeting_audit_meeting
  ON clarion_circle_meeting_audit(meeting_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_clarion_meeting_audit_circle
  ON clarion_circle_meeting_audit(circle_id, created_at DESC);
