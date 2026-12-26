-- Peebee Groceries Complete Concept: Supermarkets, Independent Grocery Shops, and Market
-- Additive, D1-safe migration. Hot paths guard new columns/tables with hasColumn()/hasTable().

-- 1. Online checkout idempotency & stock reservations
CREATE TABLE IF NOT EXISTS marketplace_checkout_requests (
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  user_id TEXT NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  order_ids_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (environment, user_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS store_stock_reservations (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  store_id TEXT NOT NULL REFERENCES stores(id),
  product_id TEXT NOT NULL,
  variant_id TEXT,
  outlet_id TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'committed', 'released')),
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_store_stock_res_order ON store_stock_reservations(order_id, status);
CREATE INDEX IF NOT EXISTS idx_store_stock_res_product ON store_stock_reservations(store_id, product_id, status);

-- 2. Stores: Supermarket vs Grocery Shop mode, confirm-availability, service area, market affiliation
ALTER TABLE stores ADD COLUMN grocery_mode TEXT;
ALTER TABLE stores ADD COLUMN inventory_mode TEXT;
ALTER TABLE stores ADD COLUMN service_area TEXT;
ALTER TABLE stores ADD COLUMN affiliated_market_id TEXT;

-- 3. Orders: persisted outlet, merchant fulfillment status, pickup code, market binding, shopping fee
ALTER TABLE orders ADD COLUMN outlet_id TEXT;
ALTER TABLE orders ADD COLUMN merchant_order_status TEXT;
ALTER TABLE orders ADD COLUMN merchant_pickup_code TEXT;
ALTER TABLE orders ADD COLUMN merchant_confirmed_at TEXT;
ALTER TABLE orders ADD COLUMN availability_expires_at TEXT;
ALTER TABLE orders ADD COLUMN market_id TEXT;
ALTER TABLE orders ADD COLUMN shopping_fee INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN allow_outside_market INTEGER NOT NULL DEFAULT 0;

-- 4. Products & List Items: units, variable-weight, expiry, shared taxonomy link
ALTER TABLE store_products ADD COLUMN unit_label TEXT;
ALTER TABLE store_products ADD COLUMN is_variable_weight INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_products ADD COLUMN weight_variance_pct INTEGER NOT NULL DEFAULT 15;
ALTER TABLE store_products ADD COLUMN expiry_date TEXT;
ALTER TABLE store_products ADD COLUMN catalog_family_id TEXT;
ALTER TABLE store_products ADD COLUMN catalog_variant_id TEXT;

ALTER TABLE list_items ADD COLUMN unit_label TEXT;
ALTER TABLE list_items ADD COLUMN quantity_decimal REAL;
ALTER TABLE list_items ADD COLUMN max_unit_price INTEGER;
ALTER TABLE list_items ADD COLUMN allow_substitution INTEGER NOT NULL DEFAULT 1;
ALTER TABLE list_items ADD COLUMN measured_weight REAL;
ALTER TABLE list_items ADD COLUMN catalog_variant_id TEXT;

-- 5. Shared Peebee Grocery Taxonomy (reusable families & variants)
CREATE TABLE IF NOT EXISTS grocery_catalog_families (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  default_unit TEXT NOT NULL DEFAULT 'kg',
  is_perishable INTEGER NOT NULL DEFAULT 1,
  cold_chain_required INTEGER NOT NULL DEFAULT 0,
  image_url TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS grocery_catalog_variants (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES grocery_catalog_families(id),
  label TEXT NOT NULL,
  variety TEXT,
  size_label TEXT,
  color_label TEXT,
  ripeness_label TEXT,
  unit_label TEXT NOT NULL DEFAULT 'kg',
  unit_approximate INTEGER NOT NULL DEFAULT 0,
  image_url TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_grocery_variants_family ON grocery_catalog_variants(family_id, active);

-- 6. Registered Physical Markets, Dated Price Guides, and Affiliated Outlets
CREATE TABLE IF NOT EXISTS grocery_markets (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  area TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Entebbe',
  address TEXT,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  opening_hours_json TEXT,
  categories_json TEXT,
  default_shopping_fee INTEGER NOT NULL DEFAULT 3000,
  stage_radius_km REAL NOT NULL DEFAULT 1.5,
  fallback_radius_km REAL NOT NULL DEFAULT 5.0,
  active INTEGER NOT NULL DEFAULT 1,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS grocery_market_guides (
  id TEXT PRIMARY KEY,
  market_id TEXT NOT NULL REFERENCES grocery_markets(id),
  variant_id TEXT NOT NULL REFERENCES grocery_catalog_variants(id),
  min_price_ugx INTEGER NOT NULL CHECK (min_price_ugx >= 0),
  max_price_ugx INTEGER NOT NULL CHECK (max_price_ugx >= min_price_ugx),
  availability_signal TEXT NOT NULL DEFAULT 'available' CHECK (availability_signal IN ('available', 'seasonal', 'scarce', 'unavailable')),
  guide_source TEXT DEFAULT 'Peebee Market Survey',
  guide_updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (market_id, variant_id)
);

CREATE TABLE IF NOT EXISTS grocery_market_outlets (
  id TEXT PRIMARY KEY,
  market_id TEXT NOT NULL REFERENCES grocery_markets(id),
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  outlet_id TEXT NOT NULL REFERENCES merchant_outlets(id),
  stall_number TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'suspended')),
  verified_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (market_id, outlet_id)
);

-- 7. Market Shortfall Top-ups & Optional Capped Cash Reimbursement
CREATE TABLE IF NOT EXISTS order_shortfall_requests (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  customer_id TEXT NOT NULL REFERENCES users(id),
  shortfall_amount INTEGER NOT NULL CHECK (shortfall_amount > 0),
  reason TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'wallet_topup' CHECK (mode IN ('wallet_topup', 'capped_cash_reimbursement')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved_funded', 'rider_accepted_cash', 'declined', 'expired')),
  rider_consented_cash INTEGER NOT NULL DEFAULT 0,
  customer_consented_cash INTEGER NOT NULL DEFAULT 0,
  receipt_photo_url TEXT,
  expires_at TEXT,
  resolved_at TEXT,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_shortfall_order ON order_shortfall_requests(order_id, status);

-- 8. Item-Level Grocery & Market Disputes (Customer, Merchant, Rider -> Admin Resolution)
CREATE TABLE IF NOT EXISTS grocery_order_disputes (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  merchant_id TEXT,
  merchant_payment_id TEXT,
  list_item_id TEXT,
  raised_by_user_id TEXT NOT NULL REFERENCES users(id),
  raised_by_role TEXT NOT NULL CHECK (raised_by_role IN ('customer', 'merchant', 'rider')),
  reason TEXT NOT NULL CHECK (reason IN ('wrong_variant', 'quantity_weight', 'damaged', 'expired_spoiled', 'missing_item', 'undelivered', 'price_mismatch', 'other')),
  is_perishable INTEGER NOT NULL DEFAULT 0,
  evidence_photo_url TEXT,
  notes TEXT,
  claimed_amount_ugx INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved_refund', 'resolved_replace', 'resolved_merchant', 'dismissed')),
  resolution_note TEXT,
  refunded_amount_ugx INTEGER NOT NULL DEFAULT 0,
  resolved_by TEXT REFERENCES users(id),
  resolved_at TEXT,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_grocery_disputes_status ON grocery_order_disputes(status, created_at);
CREATE INDEX IF NOT EXISTS idx_grocery_disputes_order ON grocery_order_disputes(order_id);

-- 9. Re-activate Market Stall category and add Independent Grocery Shop category
UPDATE merchant_categories SET active = 1 WHERE id = 'mcat_market';
INSERT OR IGNORE INTO merchant_categories (id, slug, name, active, sort_order) VALUES
  ('mcat_grocery_shop', 'grocery-shop', 'Grocery Shop / Fresh Produce Stall', 1, 15);

-- 10. Admin-controlled Grocery mode & policy settings (safe defaults)
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('groceries_supermarkets_enabled', '1'),
  ('groceries_shops_enabled', '1'),
  ('groceries_market_enabled', '1'),
  ('groceries_small_seller_onboarding_enabled', '1'),
  ('groceries_confirm_availability_enabled', '1'),
  ('groceries_confirm_availability_minutes', '15'),
  ('groceries_stock_reservation_minutes', '20'),
  ('groceries_market_cash_reimbursement_enabled', '0'),
  ('groceries_market_cash_reimbursement_cap_ugx', '15000'),
  ('groceries_market_shortfall_timeout_minutes', '10');

-- 11. Starter Peebee Grocery Taxonomy & Entebbe Markets (idempotent seed)
INSERT OR IGNORE INTO grocery_catalog_families (id, slug, name, category, description, default_unit, is_perishable, cold_chain_required) VALUES
  ('gfam_tomatoes', 'tomatoes', 'Tomatoes', 'Fresh Produce', 'Fresh local tomatoes sold by heap or kilogram', 'kg', 1, 0),
  ('gfam_matooke', 'matooke', 'Matooke', 'Fresh Produce', 'Green cooking bananas sold by bunch or cluster', 'bunch', 1, 0),
  ('gfam_mangoes', 'mangoes', 'Mangoes', 'Fruits', 'Fresh seasonal mangoes', 'piece', 1, 0),
  ('gfam_apples', 'apples', 'Apples', 'Fruits', 'Crisp red or green apples', 'piece', 1, 0),
  ('gfam_onions', 'onions', 'Onions', 'Fresh Produce', 'Red or white dry onions', 'kg', 1, 0),
  ('gfam_milk', 'fresh-milk', 'Fresh Milk', 'Dairy & Eggs', 'Chilled fresh dairy milk', 'litre', 1, 1),
  ('gfam_rice', 'rice', 'Rice', 'Pantry & Grains', 'Super or aromatic rice', 'kg', 0, 0),
  ('gfam_cooking_oil', 'cooking-oil', 'Cooking Oil', 'Pantry & Grains', 'Vegetable cooking oil', 'litre', 0, 0);

INSERT OR IGNORE INTO grocery_catalog_variants (id, family_id, label, variety, size_label, color_label, ripeness_label, unit_label, unit_approximate) VALUES
  ('gvar_tomatoes_kg', 'gfam_tomatoes', 'Fresh Tomatoes (1 kg)', 'Local', 'Medium', 'Red', 'Ripe', 'kg', 0),
  ('gvar_tomatoes_heap', 'gfam_tomatoes', 'Tomatoes (Market Heap)', 'Local', 'Large', 'Red', 'Ripe', 'heap', 1),
  ('gvar_matooke_med', 'gfam_matooke', 'Matooke (Medium Bunch)', 'Kibuzi', 'Medium', 'Green', 'Fresh', 'bunch', 1),
  ('gvar_matooke_large', 'gfam_matooke', 'Matooke (Large Bunch)', 'Mpologoma', 'Large', 'Green', 'Fresh', 'bunch', 1),
  ('gvar_mangoes_ripe', 'gfam_mangoes', 'Ripe Mangoes (3 pcs)', 'Local Sweet', 'Medium', 'Yellow', 'Ripe', 'pack', 0),
  ('gvar_apples_red', 'gfam_apples', 'Red Apples (4 pcs)', 'Red Delicious', 'Medium', 'Red', 'Ripe', 'pack', 0),
  ('gvar_apples_green', 'gfam_apples', 'Green Apples (4 pcs)', 'Granny Smith', 'Medium', 'Green', 'Crisp', 'pack', 0),
  ('gvar_onions_kg', 'gfam_onions', 'Red Onions (1 kg)', 'Red', 'Medium', 'Red', 'Dry', 'kg', 0),
  ('gvar_milk_1l', 'gfam_milk', 'Fresh Milk (1 Litre)', 'Whole', '1L', 'White', 'Chilled', 'litre', 0),
  ('gvar_rice_1kg', 'gfam_rice', 'Super Rice (1 kg)', 'Super', '1kg', 'White', 'Dry', 'kg', 0),
  ('gvar_oil_1l', 'gfam_cooking_oil', 'Cooking Oil (1 Litre)', 'Vegetable', '1L', 'Golden', 'Sealed', 'litre', 0);

INSERT OR IGNORE INTO grocery_markets (id, slug, name, area, city, address, lat, lng, categories_json, default_shopping_fee, stage_radius_km, fallback_radius_km, active, environment) VALUES
  ('gmkt_kitoro', 'kitoro-market', 'Kitoro Market', 'Kitoro', 'Entebbe', 'Kitoro Main Market, Entebbe', 0.0564, 32.4637, '["Fresh Produce","Fruits","Pantry & Grains","Dairy & Eggs"]', 3000, 1.5, 5.0, 1, 'live'),
  ('gmkt_entebbe_central', 'entebbe-central-market', 'Entebbe Central Market', 'Central', 'Entebbe', 'Kampala Rd, Entebbe', 0.0642, 32.4718, '["Fresh Produce","Fruits","Pantry & Grains","Dairy & Eggs"]', 3000, 1.5, 5.0, 1, 'live');

INSERT OR IGNORE INTO grocery_market_guides (id, market_id, variant_id, min_price_ugx, max_price_ugx, availability_signal, guide_source) VALUES
  ('gmg_kitoro_tom_kg', 'gmkt_kitoro', 'gvar_tomatoes_kg', 4000, 6000, 'available', 'Peebee Market Survey'),
  ('gmg_kitoro_tom_hp', 'gmkt_kitoro', 'gvar_tomatoes_heap', 2000, 3500, 'available', 'Peebee Market Survey'),
  ('gmg_kitoro_mat_md', 'gmkt_kitoro', 'gvar_matooke_med', 18000, 26000, 'available', 'Peebee Market Survey'),
  ('gmg_kitoro_mat_lg', 'gmkt_kitoro', 'gvar_matooke_large', 26000, 38000, 'available', 'Peebee Market Survey'),
  ('gmg_kitoro_mango', 'gmkt_kitoro', 'gvar_mangoes_ripe', 3000, 5000, 'seasonal', 'Peebee Market Survey'),
  ('gmg_kitoro_apple_r', 'gmkt_kitoro', 'gvar_apples_red', 6000, 8500, 'available', 'Peebee Market Survey'),
  ('gmg_kitoro_onion', 'gmkt_kitoro', 'gvar_onions_kg', 4500, 6500, 'available', 'Peebee Market Survey'),
  ('gmg_kitoro_rice', 'gmkt_kitoro', 'gvar_rice_1kg', 4500, 6000, 'available', 'Peebee Market Survey'),
  ('gmg_ent_tom_kg', 'gmkt_entebbe_central', 'gvar_tomatoes_kg', 4000, 6500, 'available', 'Peebee Market Survey'),
  ('gmg_ent_mat_md', 'gmkt_entebbe_central', 'gvar_matooke_med', 20000, 28000, 'available', 'Peebee Market Survey'),
  ('gmg_ent_apple_g', 'gmkt_entebbe_central', 'gvar_apples_green', 6500, 9000, 'available', 'Peebee Market Survey'),
  ('gmg_ent_oil', 'gmkt_entebbe_central', 'gvar_oil_1l', 8500, 10500, 'available', 'Peebee Market Survey');
