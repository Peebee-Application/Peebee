-- 0378: Hardened PIN-protected USSD session engine, step replay cache, and
-- member confirmation/dispute records for officer-logged physical cash entries.
-- Manual additive D1 migration; all API routes guard with hasTable().

CREATE TABLE IF NOT EXISTS clarion_ussd_credentials (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  pin_algo TEXT NOT NULL DEFAULT 'pbkdf2_sha256_v1',
  preferred_locale TEXT NOT NULL DEFAULT 'en',
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK(failed_attempts >= 0),
  locked_until INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS clarion_ussd_sessions (
  id TEXT PRIMARY KEY,
  provider_session_id TEXT NOT NULL,
  gateway_dialect TEXT NOT NULL CHECK(gateway_dialect IN ('africas_talking','freeflow')),
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  phone_hash TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  pin_verified INTEGER NOT NULL DEFAULT 0 CHECK(pin_verified IN (0,1)),
  selected_group_id TEXT REFERENCES clarion_groups(id),
  selected_circle_id TEXT REFERENCES clarion_circles(id),
  current_node TEXT NOT NULL DEFAULT 'pin_entry',
  draft_json TEXT NOT NULL DEFAULT '{}',
  next_seq INTEGER NOT NULL DEFAULT 1,
  closed INTEGER NOT NULL DEFAULT 0 CHECK(closed IN (0,1)),
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(gateway_dialect, provider_session_id)
);

CREATE INDEX IF NOT EXISTS idx_clarion_ussd_sessions_expiry
  ON clarion_ussd_sessions(expires_at);

CREATE TABLE IF NOT EXISTS clarion_ussd_steps (
  session_id TEXT NOT NULL REFERENCES clarion_ussd_sessions(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL CHECK(sequence > 0),
  raw_segment_redacted TEXT NOT NULL,
  response_body TEXT NOT NULL,
  is_terminal INTEGER NOT NULL CHECK(is_terminal IN (0,1)),
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(session_id, sequence)
);

CREATE INDEX IF NOT EXISTS idx_clarion_ussd_steps_expiry
  ON clarion_ussd_steps(expires_at);

CREATE TRIGGER IF NOT EXISTS trg_clarion_ussd_steps_no_update
  BEFORE UPDATE ON clarion_ussd_steps
  BEGIN SELECT RAISE(ABORT, 'ussd step history is immutable'); END;

CREATE TABLE IF NOT EXISTS clarion_circle_cash_member_confirmations (
  entry_id TEXT PRIMARY KEY REFERENCES clarion_circle_cash_entries(id),
  member_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK(decision IN ('confirmed','disputed')),
  channel TEXT NOT NULL CHECK(channel IN ('in_app','ussd')),
  note TEXT NOT NULL DEFAULT '',
  responded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_cash_member_confirm_member
  ON clarion_circle_cash_member_confirmations(member_id, decision, responded_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_clarion_cash_member_confirm_no_update
  BEFORE UPDATE ON clarion_circle_cash_member_confirmations
  BEGIN SELECT RAISE(ABORT, 'member confirmations are append-only'); END;

CREATE TRIGGER IF NOT EXISTS trg_clarion_cash_member_confirm_no_delete
  BEFORE DELETE ON clarion_circle_cash_member_confirmations
  BEGIN SELECT RAISE(ABORT, 'member confirmations are append-only'); END;
