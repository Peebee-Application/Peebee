-- Peebee Wholesale Marketplace (buy.wholesale) — Phases 1, 2 & 3
-- Manual D1 migration (all code reads/writes are guarded with hasTable()).
-- Renumbered to 0385 because 0384_learn_play_course_receipts.sql already exists on main.

CREATE TABLE IF NOT EXISTS wholesale_suppliers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  business_name TEXT NOT NULL,
  supplier_type TEXT NOT NULL DEFAULT 'wholesaler',
  district TEXT NOT NULL,
  area TEXT,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  quality_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wholesale_suppliers_status ON wholesale_suppliers(status);
CREATE INDEX IF NOT EXISTS idx_wholesale_suppliers_district ON wholesale_suppliers(district);

CREATE TABLE IF NOT EXISTS wholesale_category_rules (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  default_unit TEXT NOT NULL,
  min_order_qty INTEGER NOT NULL DEFAULT 1,
  min_order_value_ugx INTEGER NOT NULL DEFAULT 0,
  perishability TEXT NOT NULL DEFAULT 'ambient',
  default_shelf_life_hours INTEGER NOT NULL DEFAULT 168,
  allow_relay INTEGER NOT NULL DEFAULT 1,
  requires_quality_cert INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO wholesale_category_rules
  (id, category, label, default_unit, min_order_qty, min_order_value_ugx, perishability, default_shelf_life_hours, allow_relay, requires_quality_cert)
VALUES
  ('wcr_produce', 'produce', 'Fresh Produce', 'crate', 2, 50000, 'perishable', 48, 1, 0),
  ('wcr_matooke', 'matooke', 'Matooke & Bananas', 'bunch', 3, 60000, 'semi_perishable', 96, 1, 0),
  ('wcr_grains', 'grains', 'Grains & Pulses', 'sack_50kg', 1, 100000, 'ambient', 2160, 1, 0),
  ('wcr_flour', 'flour', 'Flour & Meals', 'bag_25kg', 2, 80000, 'ambient', 1440, 1, 0),
  ('wcr_oil', 'cooking_oil', 'Cooking Oil & Liquids', 'jerrycan_20l', 1, 120000, 'ambient', 4320, 1, 1),
  ('wcr_dairy', 'dairy', 'Dairy & Cold Chain', 'crate', 1, 75000, 'highly_perishable', 24, 0, 1),
  ('wcr_dry_goods', 'dry_goods', 'Dry Goods & Packaged', 'carton', 2, 60000, 'ambient', 2880, 1, 0);

CREATE TABLE IF NOT EXISTS wholesale_lots (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  unit TEXT NOT NULL,
  base_price_ugx INTEGER NOT NULL,
  moq_qty INTEGER NOT NULL DEFAULT 1,
  available_qty INTEGER NOT NULL DEFAULT 0,
  tier_breaks_json TEXT NOT NULL DEFAULT '[]',
  district TEXT NOT NULL,
  origin_area TEXT,
  lat REAL,
  lng REAL,
  perishability TEXT NOT NULL DEFAULT 'semi_perishable',
  freshness_tier TEXT NOT NULL DEFAULT 'standard',
  rescue_discount_pct INTEGER NOT NULL DEFAULT 0,
  shelf_life_hours INTEGER NOT NULL DEFAULT 72,
  pool_eligible INTEGER NOT NULL DEFAULT 0,
  is_kitchen_staple INTEGER NOT NULL DEFAULT 0,
  photo_url TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wholesale_lots_category ON wholesale_lots(category, active);
CREATE INDEX IF NOT EXISTS idx_wholesale_lots_district ON wholesale_lots(district, active);
CREATE INDEX IF NOT EXISTS idx_wholesale_lots_supplier ON wholesale_lots(supplier_id);
CREATE INDEX IF NOT EXISTS idx_wholesale_lots_rescue ON wholesale_lots(freshness_tier, active);

CREATE TABLE IF NOT EXISTS wholesale_product_rules (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL UNIQUE,
  override_moq_qty INTEGER,
  override_min_order_value_ugx INTEGER,
  override_allow_relay INTEGER,
  override_shelf_life_hours INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wholesale_cert_approvals (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL,
  cert_type TEXT NOT NULL,
  cert_number TEXT,
  document_key TEXT,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  review_note TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wholesale_certs_status ON wholesale_cert_approvals(status);
CREATE INDEX IF NOT EXISTS idx_wholesale_certs_supplier ON wholesale_cert_approvals(supplier_id);

CREATE TABLE IF NOT EXISTS wholesale_orders (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  buyer_user_id TEXT NOT NULL,
  pool_id TEXT,
  qty INTEGER NOT NULL,
  unit TEXT NOT NULL,
  unit_price_ugx INTEGER NOT NULL,
  subtotal_ugx INTEGER NOT NULL,
  delivery_fee_ugx INTEGER NOT NULL DEFAULT 0,
  commission_ugx INTEGER NOT NULL DEFAULT 0,
  total_ugx INTEGER NOT NULL,
  delivery_mode TEXT NOT NULL DEFAULT 'direct_vehicle',
  corridor_id TEXT,
  buyer_address_type TEXT NOT NULL DEFAULT 'commercial',
  buyer_area TEXT,
  buyer_lat REAL,
  buyer_lng REAL,
  distance_km REAL NOT NULL DEFAULT 0,
  handover_pin TEXT NOT NULL,
  handover_pin_attempts INTEGER NOT NULL DEFAULT 0,
  handover_pin_locked_at TEXT,
  pickup_photo_key TEXT,
  station_photo_key TEXT,
  received_qty REAL,
  variance_pct REAL,
  settled_amount_ugx INTEGER,
  escrow_ledger_tx_id TEXT,
  settlement_ledger_tx_id TEXT,
  escrow_refund_ledger_tx_id TEXT,
  status TEXT NOT NULL DEFAULT 'quoted',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wholesale_orders_buyer ON wholesale_orders(buyer_user_id);
CREATE INDEX IF NOT EXISTS idx_wholesale_orders_supplier ON wholesale_orders(supplier_id);
CREATE INDEX IF NOT EXISTS idx_wholesale_orders_status ON wholesale_orders(status);

-- Phase 2: Harvest Rescue push notification dedupe log
CREATE TABLE IF NOT EXISTS wholesale_rescue_notifications (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL,
  recipient_user_id TEXT NOT NULL,
  venue_id TEXT,
  distance_km REAL,
  status TEXT NOT NULL DEFAULT 'sent',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(lot_id, recipient_user_id)
);

-- Phase 2: Pooled Group MOQs
CREATE TABLE IF NOT EXISTS wholesale_pools (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL,
  target_qty INTEGER NOT NULL,
  pledged_qty INTEGER NOT NULL DEFAULT 0,
  unit_price_ugx INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  expires_at TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  settled_order_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wholesale_pools_lot ON wholesale_pools(lot_id, status);

CREATE TABLE IF NOT EXISTS wholesale_pool_members (
  id TEXT PRIMARY KEY,
  pool_id TEXT NOT NULL,
  buyer_user_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  amount_ugx INTEGER NOT NULL,
  escrow_ledger_tx_id TEXT,
  refund_ledger_tx_id TEXT,
  status TEXT NOT NULL DEFAULT 'pledged',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wholesale_pool_members_pool ON wholesale_pool_members(pool_id);

-- Phase 2: USSD / voice-note lot posting drafts
CREATE TABLE IF NOT EXISTS wholesale_lot_drafts (
  id TEXT PRIMARY KEY,
  supplier_user_id TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'ussd',
  raw_text TEXT,
  voice_note_key TEXT,
  parsed_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  published_lot_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wholesale_lot_drafts_status ON wholesale_lot_drafts(status);

-- Phase 3: Intercity regional bus relay corridors
CREATE TABLE IF NOT EXISTS wholesale_bus_corridors (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  origin_district TEXT NOT NULL,
  destination_district TEXT NOT NULL,
  operator_name TEXT NOT NULL,
  distance_km REAL NOT NULL,
  avg_speed_kmh REAL NOT NULL DEFAULT 45,
  dwell_hours REAL NOT NULL DEFAULT 4,
  max_payload_kg REAL NOT NULL DEFAULT 1500,
  base_fee_ugx INTEGER NOT NULL DEFAULT 15000,
  per_kg_fee_ugx INTEGER NOT NULL DEFAULT 300,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Phase 3: Per-leg relay handoff and escrow settlement tracking
CREATE TABLE IF NOT EXISTS wholesale_relay_legs (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  leg_type TEXT NOT NULL,
  leg_order INTEGER NOT NULL,
  handler_user_id TEXT,
  amount_ugx INTEGER NOT NULL,
  handoff_pin TEXT NOT NULL,
  handoff_pin_attempts INTEGER NOT NULL DEFAULT 0,
  handoff_pin_locked_at TEXT,
  handoff_photo_key TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  settlement_ledger_tx_id TEXT,
  handed_over_at TEXT,
  settled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(order_id, leg_type)
);

CREATE INDEX IF NOT EXISTS idx_wholesale_relay_legs_order ON wholesale_relay_legs(order_id);

-- Default-OFF & safe-default settings (Phases 1, 2 & 3)
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('wholesale_enabled', '0'),
  ('wholesale_featured_on_buy', '0'),
  ('wholesale_buy_nav_priority', '6'),
  ('wholesale_acceptable_variance_pct', '3'),
  ('wholesale_relay_dwell_hours', '2'),
  ('wholesale_cert_renewal_alert_days', '90'),
  ('wholesale_default_commission_pct', '5'),
  ('wholesale_rescue_push_enabled', '0'),
  ('wholesale_rescue_push_radius_km', '15'),
  ('wholesale_pooling_enabled', '0'),
  ('wholesale_pool_window_hours', '24'),
  ('wholesale_ussd_voice_posting_enabled', '0'),
  ('wholesale_intercity_bus_relay_enabled', '0'),
  ('wholesale_relay_per_leg_settlement_enabled', '0'),
  ('wholesale_bus_default_dwell_hours', '4');
