-- Audit 11 — Retail Stores & Marketplace: Physical Mall Grouping, Promo Snapshot & Stacking Policy
-- Additive, D1-safe migration. Hot paths guard new tables/columns with hasTable()/hasColumn().

-- 1. Admin-verified physical mall / plaza grouping (grouping only — never a merchant payee; tenants are independent stores)
CREATE TABLE IF NOT EXISTS retail_malls (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  area TEXT,
  city TEXT NOT NULL DEFAULT 'Kampala',
  address TEXT,
  lat REAL,
  lng REAL,
  verification_status TEXT NOT NULL DEFAULT 'candidate' CHECK (verification_status IN ('candidate', 'verified', 'disabled')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_retail_malls_env_status ON retail_malls(environment, status, verification_status);

-- 2. Optional store -> physical mall link and explicit retail department classification
ALTER TABLE stores ADD COLUMN mall_id TEXT REFERENCES retail_malls(id);
ALTER TABLE stores ADD COLUMN department TEXT;
CREATE INDEX IF NOT EXISTS idx_stores_mall_id ON stores(mall_id);

-- 3. Retain accepted promotional offer terms and refund basis on each store order for returns/reconciliation
ALTER TABLE orders ADD COLUMN applied_promo_snapshot_json TEXT;

-- 4. Explicit multi-store promotional stacking policy ('per_store' = each independent merchant's offer applies to its own items; 'single_basket' = one offer per combined basket)
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('marketplace_promo_stacking_mode', 'per_store');
