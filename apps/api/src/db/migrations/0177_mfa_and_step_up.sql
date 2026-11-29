-- Additive only. Policy remains disabled until the operator enables it after rollout.
CREATE TABLE IF NOT EXISTS account_security (
 user_id TEXT PRIMARY KEY REFERENCES users(id), token_epoch TEXT,
 secret_cipher TEXT, factor_version TEXT, enabled_at TEXT, last_totp_step INTEGER NOT NULL DEFAULT -1,
 pending_cipher TEXT, pending_jti TEXT, pending_expires_at INTEGER, pending_attempts INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS security_recovery_codes (
 code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), factor_version TEXT NOT NULL, consumed_at INTEGER
);
CREATE INDEX IF NOT EXISTS security_recovery_owner ON security_recovery_codes(user_id,factor_version);
CREATE TABLE IF NOT EXISTS security_challenges (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), jti TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('session','payment')), action_hash TEXT,
 factor_version TEXT, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
 consumed_at INTEGER, grant_hash TEXT, grant_expires_at INTEGER, grant_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS security_challenge_expiry ON security_challenges(expires_at);
CREATE TABLE IF NOT EXISTS security_audit_log (
 id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id), actor_kind TEXT NOT NULL DEFAULT 'account',
 event TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS security_audit_time ON security_audit_log(created_at);
