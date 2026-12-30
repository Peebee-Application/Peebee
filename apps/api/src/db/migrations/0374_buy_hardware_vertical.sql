-- Buy Hardware Vertical: hardware store profiles, admin-managed Buy vertical categories,
-- bulky item delivery metadata on store_products, and hero/bestsellers settings.
--
-- Schema choice:
-- Keeps stores.category CHECK ('groceries', 'stores') intact (no table rebuild of `stores`).
-- Adds nullable stores.vertical TEXT ('hardware' for Hardware stores) plus hardware_profiles
-- keyed by store_id (mirroring the pharmacy_approvals pattern).
-- Existing groceries, stores, and pharmacy queries remain unchanged.
--
-- APPLY BY HAND via .github/workflows/database-migration.yml after PR merge.
-- Code guards every new table/column with hasTable() / hasColumn() so it tolerates
-- production before this migration lands.

-- 1. Stores: optional vertical discriminator (nullable; 'hardware' for hardware stores).
ALTER TABLE stores ADD COLUMN vertical TEXT;
CREATE INDEX IF NOT EXISTS idx_stores_vertical_status ON stores(vertical, status, environment);

-- 2. Hardware store profiles & approval workflow (mirrors pharmacy_approvals).
CREATE TABLE IF NOT EXISTS hardware_profiles (
  store_id TEXT PRIMARY KEY REFERENCES stores(id),
  delivery_vehicle_types_json TEXT NOT NULL DEFAULT '["boda"]',
  subcategories_json TEXT NOT NULL DEFAULT '[]',
  bulky_handling INTEGER NOT NULL DEFAULT 0,
  yard_address TEXT,
  trading_licence_url TEXT,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected', 'revoked')),
  approved_by TEXT,
  approved_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_hardware_profiles_status ON hardware_profiles(approval_status);

-- 3. Admin-managed categories per Buy vertical (no hardcoded category lists).
CREATE TABLE IF NOT EXISTS buy_vertical_categories (
  id TEXT PRIMARY KEY,
  vertical TEXT NOT NULL CHECK (vertical IN ('groceries', 'stores', 'hardware')),
  slug TEXT NOT NULL,
  label TEXT NOT NULL,
  image_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (vertical, slug, environment)
);
CREATE INDEX IF NOT EXISTS idx_buy_vertical_cats_lookup ON buy_vertical_categories(vertical, active, environment, sort_order);

-- Seed default Hardware categories (live & sandbox) idempotently.
INSERT OR IGNORE INTO buy_vertical_categories (id, vertical, slug, label, image_url, sort_order, active, environment) VALUES
  ('hw_cat_building', 'hardware', 'building-materials', 'Building materials', '/practice-buy/hardware/building.svg', 10, 1, 'live'),
  ('hw_cat_tools', 'hardware', 'tools', 'Tools', '/practice-buy/hardware/tools.svg', 20, 1, 'live'),
  ('hw_cat_garden', 'hardware', 'garden', 'Garden', '/practice-buy/hardware/garden.svg', 30, 1, 'live'),
  ('hw_cat_plumbing', 'hardware', 'plumbing', 'Plumbing', '/practice-buy/hardware/plumbing.svg', 40, 1, 'live'),
  ('hw_cat_electrical', 'hardware', 'electrical', 'Electrical', '/practice-buy/hardware/electrical.svg', 50, 1, 'live'),
  ('hw_cat_paint', 'hardware', 'paint', 'Paint', '/practice-buy/hardware/paint.svg', 60, 1, 'live'),
  ('hw_cat_cement', 'hardware', 'cement-aggregates', 'Cement & aggregates', '/practice-buy/hardware/cement.svg', 70, 1, 'live'),
  ('hw_cat_sb_building', 'hardware', 'building-materials', 'Building materials', '/practice-buy/hardware/building.svg', 10, 1, 'sandbox'),
  ('hw_cat_sb_tools', 'hardware', 'tools', 'Tools', '/practice-buy/hardware/tools.svg', 20, 1, 'sandbox'),
  ('hw_cat_sb_garden', 'hardware', 'garden', 'Garden', '/practice-buy/hardware/garden.svg', 30, 1, 'sandbox'),
  ('hw_cat_sb_plumbing', 'hardware', 'plumbing', 'Plumbing', '/practice-buy/hardware/plumbing.svg', 40, 1, 'sandbox'),
  ('hw_cat_sb_electrical', 'hardware', 'electrical', 'Electrical', '/practice-buy/hardware/electrical.svg', 50, 1, 'sandbox'),
  ('hw_cat_sb_paint', 'hardware', 'paint', 'Paint', '/practice-buy/hardware/paint.svg', 60, 1, 'sandbox'),
  ('hw_cat_sb_cement', 'hardware', 'cement-aggregates', 'Cement & aggregates', '/practice-buy/hardware/cement.svg', 70, 1, 'sandbox');

-- 4. Products: vertical category link + bulky item / vehicle requirement metadata.
ALTER TABLE store_products ADD COLUMN vertical_category_id TEXT;
ALTER TABLE store_products ADD COLUMN weight_kg REAL;
ALTER TABLE store_products ADD COLUMN size_class TEXT CHECK (size_class IS NULL OR size_class IN ('small', 'medium', 'bulky', 'oversize'));
ALTER TABLE store_products ADD COLUMN requires_vehicle TEXT CHECK (requires_vehicle IS NULL OR requires_vehicle IN ('boda', 'car', 'pickup', 'truck'));
CREATE INDEX IF NOT EXISTS idx_store_products_vertical_cat ON store_products(vertical_category_id, status);

-- 5. Admin-controlled settings for Hardware cards, radius, hero sources, and bestsellers.
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_enabled', '1');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_card_building_enabled', '1');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_card_building_label', 'Building');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_card_building_image', '/practice-buy/hardware/building.svg');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_card_tools_enabled', '1');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_card_tools_label', 'Tools');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_card_tools_image', '/practice-buy/hardware/tools.svg');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_card_garden_enabled', '1');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_card_garden_label', 'Garden');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_card_garden_image', '/practice-buy/hardware/garden.svg');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hardware_directory_radius_km', '25');
INSERT OR IGNORE INTO settings (key, value) VALUES ('buy_hero_source_groceries', 'featured');
INSERT OR IGNORE INTO settings (key, value) VALUES ('buy_hero_source_hardware', 'featured');
INSERT OR IGNORE INTO settings (key, value) VALUES ('buy_hero_source_home', 'bestsellers');
INSERT OR IGNORE INTO settings (key, value) VALUES ('buy_bestsellers_window_days', '30');
INSERT OR IGNORE INTO settings (key, value) VALUES ('buy_bestsellers_type_order', 'groceries,shops,hardware');
