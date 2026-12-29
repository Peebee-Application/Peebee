-- Unified Identity Verification Platform v2:
--   - Encrypted per-vendor API credentials (Laboremus, Smile ID, Veriff, AWS, NITA-U UGHub, MTN/Airtel Direct)
--   - Generalized user verification records across all capabilities (NIN, Phone KYC, SIM Swap, TIN, KYB, Document, Liveness, Face Dedup)
--   - Materialized per-user KYC trust tier summary (Tiers 0-3)
--   - Passkey step-up challenge bindings for wallet & profile security challenges
--
-- Fully additive: existing provider_checks, provider_passkeys, and security_challenges
-- tables keep working untouched before and after this migration is applied.

CREATE TABLE IF NOT EXISTS identity_credentials (
  provider TEXT NOT NULL,
  field TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (provider, field)
);

CREATE TABLE IF NOT EXISTS identity_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  capability TEXT NOT NULL CHECK(capability IN ('nin','phone_kyc','sim_swap','tin','kyb','document','liveness','face_dedup')),
  vendor TEXT NOT NULL CHECK(vendor IN ('mock','laboremus','smile_id','veriff','aws','nita_ughub','mtn_kyc','airtel_kyc')),
  doc_type TEXT,
  state TEXT NOT NULL CHECK(state IN ('starting','pending','review','approved','declined','expired','revoked')),
  external_id TEXT,
  identifier_hash TEXT,
  masked_identifier TEXT,
  score REAL,
  claims_encrypted TEXT,
  consent_version TEXT NOT NULL,
  reason TEXT,
  cost_micros INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  decided_at INTEGER,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at INTEGER,
  review_note TEXT,
  CHECK(environment='sandbox' OR vendor!='mock')
);

CREATE INDEX IF NOT EXISTS identity_verif_user ON identity_verifications(environment, user_id, capability, created_at);
CREATE INDEX IF NOT EXISTS identity_verif_hash ON identity_verifications(environment, capability, identifier_hash);
CREATE INDEX IF NOT EXISTS identity_verif_external ON identity_verifications(vendor, external_id);

CREATE TABLE IF NOT EXISTS user_kyc_profiles (
  user_id TEXT NOT NULL REFERENCES users(id),
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  kyc_tier INTEGER NOT NULL DEFAULT 0,
  nin_verified_at INTEGER,
  phone_kyc_verified_at INTEGER,
  permit_verified_at INTEGER,
  passport_verified_at INTEGER,
  tin_verified_at INTEGER,
  kyb_verified_at INTEGER,
  liveness_verified_at INTEGER,
  last_sim_swap_at INTEGER,
  review_flag TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, environment)
);

CREATE INDEX IF NOT EXISTS user_kyc_tier_idx ON user_kyc_profiles(environment, kyc_tier);

CREATE TABLE IF NOT EXISTS security_passkey_challenges (
  challenge_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  webauthn_challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS security_passkey_challenges_expiry ON security_passkey_challenges(expires_at);
