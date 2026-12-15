-- Identity belongs to a person, never to a shared store or a professional credential.
CREATE TABLE IF NOT EXISTS provider_checks (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
 environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
 vendor TEXT NOT NULL CHECK(vendor IN ('simulation','veriff','aws')),
 kind TEXT NOT NULL CHECK(kind IN ('document','liveness')),
 state TEXT NOT NULL CHECK(state IN ('starting','pending','review','approved','declined','expired','revoked')),
 external_id TEXT UNIQUE, attempt_id TEXT, reference_id TEXT, document_hash TEXT,
 consent_version TEXT NOT NULL, reason TEXT, cost_micros INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, decided_at INTEGER,
 reviewed_by TEXT REFERENCES users(id), reviewed_at INTEGER, review_note TEXT,
 CHECK(environment='sandbox' OR vendor!='simulation')
);
CREATE INDEX IF NOT EXISTS provider_checks_user ON provider_checks(environment,user_id,created_at);
CREATE INDEX IF NOT EXISTS provider_checks_document ON provider_checks(environment,document_hash);
CREATE UNIQUE INDEX IF NOT EXISTS provider_one_check ON provider_checks(user_id,environment) WHERE state IN ('starting','pending','review');
CREATE TABLE IF NOT EXISTS provider_identity_flags (
 user_id TEXT NOT NULL REFERENCES users(id), environment TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL,
 PRIMARY KEY(user_id,environment)
);
CREATE TABLE IF NOT EXISTS provider_passkeys (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), public_key TEXT NOT NULL, counter INTEGER NOT NULL,
 created_at INTEGER NOT NULL, last_used INTEGER, epoch TEXT, password_version TEXT
);
CREATE INDEX IF NOT EXISTS provider_keys_owner ON provider_passkeys(user_id);
CREATE TABLE IF NOT EXISTS provider_key_challenges (
 id TEXT PRIMARY KEY, user_id TEXT, challenge TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS provider_challenge_expiry ON provider_key_challenges(expires_at);
CREATE TABLE IF NOT EXISTS provider_identity_events (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), environment TEXT NOT NULL,
 event TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS provider_identity_event_time ON provider_identity_events(environment,created_at);
