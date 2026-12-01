-- Cloudinary credentials and media locators. Credential values are AES-GCM
-- ciphertexts produced by lib/crypto.ts; they are never returned by APIs.
CREATE TABLE IF NOT EXISTS cloudinary_accounts (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  cloud_name TEXT NOT NULL,
  api_key TEXT NOT NULL,
  api_secret TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cloudinary_accounts_cloud_name ON cloudinary_accounts(cloud_name);

-- Existing application rows keep their stable storage keys. This table maps
-- those keys to the Cloudinary account/public ID that owns the bytes, so
-- daily upload rotation never breaks reads for files uploaded on past days.
CREATE TABLE IF NOT EXISTS cloudinary_media (
  storage_key TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES cloudinary_accounts(id),
  public_id TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('image', 'video', 'raw')),
  delivery_type TEXT NOT NULL CHECK (delivery_type IN ('authenticated', 'private')),
  format TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(account_id, public_id)
);

CREATE INDEX IF NOT EXISTS idx_cloudinary_media_account ON cloudinary_media(account_id);

-- Pins the chosen account for the full local calendar day, even if another
-- account is linked while uploads are already in progress that day.
CREATE TABLE IF NOT EXISTS cloudinary_rotation_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  timezone TEXT NOT NULL,
  day_key TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES cloudinary_accounts(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
