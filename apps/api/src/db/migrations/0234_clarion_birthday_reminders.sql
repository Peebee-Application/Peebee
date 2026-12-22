-- Birthday reminders are individually opted in, tied to a private verified invitation.
CREATE TABLE IF NOT EXISTS clarion_birthday_reminder_settings (
  event_id TEXT PRIMARY KEY REFERENCES clarion_celebrations(id),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1))
);
CREATE TABLE IF NOT EXISTS clarion_birthday_reminders (
  event_id TEXT NOT NULL REFERENCES clarion_celebrations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  guest_id TEXT NOT NULL REFERENCES clarion_celebration_guests(id),
  invite_hash TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  allow_push INTEGER NOT NULL DEFAULT 0 CHECK(allow_push IN (0,1)),
  opted_in_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  push_claimed_at TEXT,
  push_status TEXT,
  PRIMARY KEY(event_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_birthday_reminders_user ON clarion_birthday_reminders(user_id,enabled);
