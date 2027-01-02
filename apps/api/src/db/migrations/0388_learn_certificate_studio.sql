-- Migration 0388: Peebee Learn Certificate Studio (A4 landscape SVG engine).
-- Additive only. Apply by hand to D1 before enabling Certificate Studio routes.
-- Note: migrations 0384-0387 are already assigned on main; 0388 is the next free slot.
-- All API code guards reads/writes with hasTable()/hasColumn()/hasColumns() in
-- apps/api/src/lib/schema.ts and falls back gracefully until this migration lands.

CREATE TABLE IF NOT EXISTS learn_cert_templates (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('academic', 'modern', 'institutional', 'sprouts', 'masterclass', 'compact')),
  owner_type TEXT NOT NULL CHECK (owner_type IN ('system', 'school', 'provider')),
  owner_id TEXT,
  base_template_id TEXT,
  config_json TEXT NOT NULL DEFAULT '{}',
  show_pb_watermark INTEGER NOT NULL DEFAULT 1,
  is_premium INTEGER NOT NULL DEFAULT 0,
  is_default_for_owner INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_cert_assets (
  id TEXT PRIMARY KEY,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('system', 'school', 'provider')),
  owner_id TEXT,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('logo', 'partner_logo', 'signature', 'seal')),
  r2_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_course_certificates (
  course_id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES learn_cert_templates(id),
  override_config_json TEXT NOT NULL DEFAULT '{}',
  auto_issue_on_complete INTEGER NOT NULL DEFAULT 1,
  min_exam_score_percent INTEGER,
  watermark_unlocked_tx_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_issued_certificates (
  id TEXT PRIMARY KEY,
  certificate_code TEXT NOT NULL UNIQUE,
  course_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  school_id TEXT,
  recipient_name TEXT NOT NULL,
  course_title TEXT NOT NULL,
  issuer_name TEXT NOT NULL,
  issued_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  rendered_snapshot_json TEXT NOT NULL DEFAULT '{}',
  r2_svg_key TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_learn_cert_templates_system_slug
  ON learn_cert_templates(slug)
  WHERE owner_type = 'system';
CREATE INDEX IF NOT EXISTS idx_learn_cert_templates_owner
  ON learn_cert_templates(owner_type, owner_id, is_default_for_owner);
CREATE INDEX IF NOT EXISTS idx_learn_cert_assets_owner
  ON learn_cert_assets(owner_type, owner_id, asset_type);
CREATE INDEX IF NOT EXISTS idx_learn_issued_certificates_code
  ON learn_issued_certificates(certificate_code);
CREATE INDEX IF NOT EXISTS idx_learn_issued_certificates_course_user
  ON learn_issued_certificates(course_id, user_id);
CREATE INDEX IF NOT EXISTS idx_learn_issued_certificates_school
  ON learn_issued_certificates(school_id, issued_at);
