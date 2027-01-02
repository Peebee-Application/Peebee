-- Migration 0387: Multi-tenant custom voice cloning (Kyutai Pocket TTS + ElevenLabs)
-- and paid Provider voice-cloning subscriptions.
-- Additive only. Apply by hand to D1 before enabling voice cloning in Course Studio.
-- All API code guards reads/writes with hasTable() and defaults safely until applied.

CREATE TABLE IF NOT EXISTS learn_custom_voices (
  id TEXT PRIMARY KEY,                      -- pocket-<slug>-<8hex> or el_<remote_id>
  owner_id TEXT NOT NULL,                   -- provider/admin user ID
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'org', 'public')),
  name TEXT NOT NULL,
  gender TEXT NOT NULL DEFAULT 'Neutral',
  style TEXT NOT NULL DEFAULT 'Custom Cloned Voice',
  language TEXT NOT NULL DEFAULT 'en',
  engine TEXT NOT NULL DEFAULT 'pocket-tts' CHECK (engine IN ('pocket-tts', 'elevenlabs')),
  sample_r2_key TEXT NOT NULL,              -- private reference sample stored in R2 / media store
  sample_content_type TEXT NOT NULL DEFAULT 'audio/wav',
  sample_sha256 TEXT NOT NULL,              -- invalidates TTS cache on recompile
  sample_duration_sec REAL,
  profile_r2_key TEXT,                      -- compiled .safetensors (Pocket TTS) in R2
  remote_voice_id TEXT,                     -- ElevenLabs voice_id or Railway voice_id
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'compiled', 'error')),
  compile_error TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  consent_confirmed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_learn_custom_voices_owner
  ON learn_custom_voices(owner_id, status, is_active);
CREATE INDEX IF NOT EXISTS idx_learn_custom_voices_created
  ON learn_custom_voices(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_learn_custom_voices_engine
  ON learn_custom_voices(engine, status);

CREATE TABLE IF NOT EXISTS learn_voice_clone_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'standard' CHECK (tier IN ('standard', 'premium')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'expired')),
  amount_ugx INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'UGX',
  payment_method TEXT NOT NULL DEFAULT 'wallet',
  payment_ref TEXT UNIQUE,
  starts_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_learn_voice_clone_subs_user
  ON learn_voice_clone_subscriptions(user_id, status, expires_at);
