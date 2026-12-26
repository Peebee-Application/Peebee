-- Peebee Groceries v2: Entebbe Discovery Directory, Variant Thumbnails & Quantity Steps, Market Idempotency
-- Additive, D1-safe migration. Hot paths guard new columns/tables with hasColumn()/hasTable().

-- 1. Verified Public Discovery Directory (unclaimed candidates — cannot take orders until onboarded & claimed)
CREATE TABLE IF NOT EXISTS grocery_discovery_listings (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('supermarket', 'grocery_shop')),
  name TEXT NOT NULL,
  branch_label TEXT,
  area TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Entebbe',
  address TEXT,
  lat REAL,
  lng REAL,
  status TEXT NOT NULL DEFAULT 'unclaimed' CHECK (status IN ('unclaimed', 'field_verification', 'claimed', 'disabled')),
  claimed_store_id TEXT REFERENCES stores(id),
  source_name TEXT NOT NULL DEFAULT 'Public business listing',
  source_url TEXT,
  source_date TEXT NOT NULL DEFAULT '2026-12-26',
  provenance_note TEXT,
  image_url TEXT,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_grocery_discovery_type ON grocery_discovery_listings(entity_type, status, city);

-- 2. Market metadata: verification status, provenance, market-day schedule, illustrative image
ALTER TABLE grocery_markets ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'candidate';
ALTER TABLE grocery_markets ADD COLUMN source_note TEXT;
ALTER TABLE grocery_markets ADD COLUMN source_date TEXT;
ALTER TABLE grocery_markets ADD COLUMN market_days_label TEXT;
ALTER TABLE grocery_markets ADD COLUMN image_url TEXT;

-- 3. Product variant quantity steps, illustrative flag, and quality options
ALTER TABLE grocery_catalog_variants ADD COLUMN quantity_step REAL NOT NULL DEFAULT 1;
ALTER TABLE grocery_catalog_variants ADD COLUMN min_quantity REAL NOT NULL DEFAULT 1;
ALTER TABLE grocery_catalog_variants ADD COLUMN image_is_illustrative INTEGER NOT NULL DEFAULT 1;
ALTER TABLE grocery_catalog_variants ADD COLUMN quality_options_json TEXT;

-- 4. Market Order Idempotency & Budget Cap
CREATE TABLE IF NOT EXISTS grocery_market_order_requests (
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  user_id TEXT NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (environment, user_id, idempotency_key)
);

ALTER TABLE orders ADD COLUMN market_budget_cap_ugx INTEGER;

-- 5. Admin-configurable directory & market dispatch settings
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('groceries_directory_radius_km', '15'),
  ('groceries_market_stage_priority_enabled', '1'),
  ('groceries_discovery_unclaimed_visible', '1');

-- 6. Enrich existing Entebbe markets (deduplicated — never duplicate gmkt_kitoro / gmkt_entebbe_central)
UPDATE grocery_markets
SET verification_status = 'candidate',
    address = 'Near Kitoro Taxi Park (6GGJ3F56+3V), Entebbe',
    market_days_label = 'Daily · 6:00 AM – 8:00 PM (verify local hours)',
    source_note = 'Entebbe Municipality Kitooro Market profile & Mapcarta N4535945174',
    source_date = '2026-12-26',
    image_url = '/groceries/markets/kitoro.svg',
    updated_at = datetime('now')
WHERE id = 'gmkt_kitoro';

UPDATE grocery_markets
SET verification_status = 'candidate',
    address = 'Division A, Central Entebbe (exact pin to confirm)',
    market_days_label = 'Daily · Hours to confirm locally',
    source_note = 'Entebbe Municipal Council FY 2025/2026 procurement notice',
    source_date = '2026-12-26',
    image_url = '/groceries/markets/entebbe-central.svg',
    updated_at = datetime('now')
WHERE id = 'gmkt_entebbe_central';

-- 7. Seed additional distinct variants & illustrative SVG thumbnails + unit-appropriate quantity steps
INSERT OR IGNORE INTO grocery_catalog_variants (id, family_id, label, variety, size_label, color_label, ripeness_label, unit_label, unit_approximate, quantity_step, min_quantity, image_url, quality_options_json) VALUES
  ('gvar_tomatoes_small_kg', 'gfam_tomatoes', 'Small Salad Tomatoes (1 kg)', 'Local Small', 'Small', 'Red', 'Firm Ripe', 'kg', 0, 0.5, 0.5, '/groceries/variants/tomatoes-small.svg', '["Firm ripe","Very ripe","Mixed"]'),
  ('gvar_mangoes_green', 'gfam_mangoes', 'Green Mangoes (3 pcs)', 'Local Raw', 'Medium', 'Green', 'Unripe / Green', 'pack', 0, 1, 1, '/groceries/variants/mangoes-green.svg', '["Firm green","Slightly turning"]');

UPDATE grocery_catalog_variants SET quantity_step = 0.5, min_quantity = 0.5, image_url = '/groceries/variants/tomatoes-large.svg', quality_options_json = '["Firm ripe","Very ripe","Mixed"]' WHERE id = 'gvar_tomatoes_kg';
UPDATE grocery_catalog_variants SET quantity_step = 1, min_quantity = 1, image_url = '/groceries/variants/tomatoes-heap.svg', quality_options_json = '["Firm ripe","Very ripe"]' WHERE id = 'gvar_tomatoes_heap';
UPDATE grocery_catalog_variants SET quantity_step = 1, min_quantity = 1, image_url = '/groceries/variants/matooke-med.svg', quality_options_json = '["Fresh green","Medium fingers"]' WHERE id = 'gvar_matooke_med';
UPDATE grocery_catalog_variants SET quantity_step = 1, min_quantity = 1, image_url = '/groceries/variants/matooke-large.svg', quality_options_json = '["Large fingers","Fresh green"]' WHERE id = 'gvar_matooke_large';
UPDATE grocery_catalog_variants SET quantity_step = 1, min_quantity = 1, image_url = '/groceries/variants/mangoes-ripe.svg', quality_options_json = '["Sweet ripe","Firm ripe"]' WHERE id = 'gvar_mangoes_ripe';
UPDATE grocery_catalog_variants SET quantity_step = 1, min_quantity = 1, image_url = '/groceries/variants/apples-red.svg', quality_options_json = '["Crisp red","Sweet"]' WHERE id = 'gvar_apples_red';
UPDATE grocery_catalog_variants SET quantity_step = 1, min_quantity = 1, image_url = '/groceries/variants/apples-green.svg', quality_options_json = '["Crisp tart","Firm"]' WHERE id = 'gvar_apples_green';
UPDATE grocery_catalog_variants SET quantity_step = 0.5, min_quantity = 0.5, image_url = '/groceries/variants/onions-red.svg', quality_options_json = '["Dry firm","Large bulbs"]' WHERE id = 'gvar_onions_kg';
UPDATE grocery_catalog_variants SET quantity_step = 0.5, min_quantity = 0.5, image_url = '/groceries/variants/milk-1l.svg', quality_options_json = '["Fresh chilled","Sealed pack"]' WHERE id = 'gvar_milk_1l';
UPDATE grocery_catalog_variants SET quantity_step = 0.5, min_quantity = 0.5, image_url = '/groceries/variants/rice-1kg.svg', quality_options_json = '["Super grade","Aromatic"]' WHERE id = 'gvar_rice_1kg';
UPDATE grocery_catalog_variants SET quantity_step = 0.5, min_quantity = 0.5, image_url = '/groceries/variants/oil-1l.svg', quality_options_json = '["Sealed bottle","Sealed jerrycan"]' WHERE id = 'gvar_oil_1l';

-- 8. Seed Entebbe-first public discovery candidates (unclaimed — never taking orders until onboarded)
INSERT OR IGNORE INTO grocery_discovery_listings (id, slug, entity_type, name, branch_label, area, city, address, lat, lng, status, source_name, source_url, source_date, provenance_note, environment) VALUES
  ('gdisc_airgate247', 'airgate247-kitoro', 'supermarket', 'Airgate247', 'Kitoro Branch', 'Kitoro', 'Entebbe', 'Akiiki Nyabongo Road, Kitoro, Entebbe', 0.0568, 32.4648, 'unclaimed', 'Mapcarta', 'https://mapcarta.com/N10628410505', '2026-12-26', 'Unclaimed discovery-only pending onboarding', 'live'),
  ('gdisc_pearl_entebbe', 'pearl-supermarket-entebbe', 'supermarket', 'Pearl Supermarket', 'Kitoro Road', 'Kitoro', 'Entebbe', '8 Kitoro Road, Entebbe', 0.0575, 32.4631, 'unclaimed', 'Near-Place Uganda', 'https://ug.near-place.com/pearl-supermarket-entebbe-8-kitoro-road-entebbe', '2026-12-26', 'Unclaimed discovery-only pending onboarding', 'live'),
  ('gdisc_upland_entebbe', 'upland-supermarket-entebbe', 'supermarket', 'Upland Supermarket', 'Kitoro Road', 'Kitoro', 'Entebbe', 'Plot 1A Kitoro Road, Entebbe', 0.0579, 32.4628, 'unclaimed', 'Near-Place Uganda', 'https://ug.near-place.com/upland-supermarket-plot-1a-kitoro-road-entebbe', '2026-12-26', 'Unclaimed discovery-only pending onboarding', 'live'),
  ('gdisc_jk_entebbe', 'jk-supermarket-kiwafu', 'supermarket', 'J K Supermarket', 'Kiwafu Road', 'Kiwafu', 'Entebbe', 'Kiwafu Road, 3F46+MJR, Entebbe', 0.0567, 32.4616, 'unclaimed', 'Public business listing', NULL, '2026-12-26', 'Unclaimed discovery-only pending onboarding', 'live'),
  ('gdisc_nvuma_shoppers', 'nvuma-shoppers-kitoro', 'supermarket', 'Nvuma Shoppers', 'Fulu Road', 'Kitoro', 'Entebbe', 'Fulu Road, Kitoro, Entebbe', 0.0561, 32.4652, 'unclaimed', 'Public business listing', NULL, '2026-12-26', 'Verify current classification before publication', 'live'),
  ('gdisc_ss_lyamutundwe', 'ss-supermarket-lyamutundwe', 'supermarket', 'S&S Supermarket', 'Lyamutundwe', 'Lyamutundwe', 'Entebbe', 'Nkumba University Close, Lyamutundwe', 0.0972, 32.5078, 'unclaimed', 'Public business listing', NULL, '2026-12-26', 'Include only within verified launch coverage', 'live'),
  ('gdisc_bromah_draft', 'bromah-supermarket-entebbe', 'supermarket', 'Bromah Supermarket', 'Entebbe (field verification)', 'Entebbe', 'Entebbe', 'Location pending field verification', NULL, NULL, 'field_verification', 'Local suggestion', NULL, '2026-12-26', 'Draft/field verification only; no invented location', 'live'),
  ('gdisc_ksl_kitooro', 'ksl-stores-kitooro', 'grocery_shop', 'KSL Stores Kitooro', 'Kitoro Leisure Park', 'Kitoro', 'Entebbe', 'Kitoro Leisure Park, 3F46+GV6, Entebbe', 0.0563, 32.4622, 'unclaimed', 'Public business listing', NULL, '2026-12-26', 'Verify active independent grocery seller/category', 'live'),
  ('gdisc_merry_central', 'merry-supermarket-entebbe', 'grocery_shop', 'Merry Supermarket', 'Central Entebbe', 'Central', 'Entebbe', 'Central Entebbe, 3F6C+WPW', 0.0623, 32.4718, 'unclaimed', 'Public business listing', NULL, '2026-12-26', 'Verify active small grocery seller/category', 'live'),
  ('gdisc_pentagon_nakiwogo', 'pentagon-supermarket-nakiwogo', 'grocery_shop', 'Pentagon Supermarket', 'Nakiwogo Road', 'Nakiwogo', 'Entebbe', 'Nakiwogo Road, Entebbe', 0.0528, 32.4561, 'unclaimed', 'Public business listing', NULL, '2026-12-26', 'Verify grocery business and classification', 'live');
