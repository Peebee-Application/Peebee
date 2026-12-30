-- 0379: Deduplicated, PIN-redacted inbound SMS command log for two-way USSD fallback.
-- Manual additive D1 migration; all API routes guard with hasTable().

CREATE TABLE IF NOT EXISTS clarion_sms_inbound_log (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  provider TEXT NOT NULL,
  external_message_id TEXT NOT NULL,
  phone_hash TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  command TEXT NOT NULL,
  body_redacted TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('processed','rejected','duplicate','error')),
  reply_summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(provider, external_message_id)
);

CREATE INDEX IF NOT EXISTS idx_clarion_sms_inbound_user
  ON clarion_sms_inbound_log(user_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_clarion_sms_inbound_no_update
  BEFORE UPDATE ON clarion_sms_inbound_log
  BEGIN SELECT RAISE(ABORT, 'inbound sms log is append-only'); END;
