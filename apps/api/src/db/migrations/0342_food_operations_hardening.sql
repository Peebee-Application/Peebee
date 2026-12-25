-- 0342_food_operations_hardening.sql
-- Additive schema for Peebee Food seller fulfillment lifecycle, dual-custody
-- pickup verification, checkout idempotency, private home-kitchen protection,
-- menu allergen/stock declarations, and food safety incident stop-sale.

ALTER TABLE orders ADD COLUMN food_seller_status TEXT
  CHECK (food_seller_status IS NULL OR food_seller_status IN ('pending_acceptance', 'accepted', 'preparing', 'ready', 'picked_up', 'rejected', 'cancelled'));
ALTER TABLE orders ADD COLUMN food_seller_accepted_at TEXT;
ALTER TABLE orders ADD COLUMN food_seller_ready_at TEXT;
ALTER TABLE orders ADD COLUMN food_seller_rejected_at TEXT;
ALTER TABLE orders ADD COLUMN food_seller_rejection_reason TEXT;
ALTER TABLE orders ADD COLUMN food_prep_minutes INTEGER;
ALTER TABLE orders ADD COLUMN food_pickup_code TEXT;
ALTER TABLE orders ADD COLUMN food_pickup_seller_confirmed_at TEXT;
ALTER TABLE orders ADD COLUMN food_pickup_rider_confirmed_at TEXT;
ALTER TABLE orders ADD COLUMN food_fulfillment_mode TEXT NOT NULL DEFAULT 'delivery'
  CHECK (food_fulfillment_mode IN ('delivery', 'collection'));
ALTER TABLE orders ADD COLUMN food_bags_count INTEGER;
ALTER TABLE orders ADD COLUMN food_checkout_idempotency_key TEXT;
ALTER TABLE orders ADD COLUMN food_checkout_payload_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_food_checkout_idempotency
  ON orders (customer_id, restaurant_id, environment, food_checkout_idempotency_key)
  WHERE food_checkout_idempotency_key IS NOT NULL;

ALTER TABLE restaurants ADD COLUMN premise_privacy TEXT NOT NULL DEFAULT 'public_storefront'
  CHECK (premise_privacy IN ('public_storefront', 'private_home'));
ALTER TABLE restaurants ADD COLUMN coarse_area TEXT;
ALTER TABLE restaurants ADD COLUMN review_required_reason TEXT;
ALTER TABLE restaurants ADD COLUMN approval_expires_at TEXT;

ALTER TABLE menu_items ADD COLUMN ingredients_text TEXT;
ALTER TABLE menu_items ADD COLUMN allergens_json TEXT;
ALTER TABLE menu_items ADD COLUMN allergen_status TEXT NOT NULL DEFAULT 'unknown'
  CHECK (allergen_status IN ('declared', 'none_known', 'unknown'));
ALTER TABLE menu_items ADD COLUMN stock_quantity INTEGER CHECK (stock_quantity IS NULL OR stock_quantity >= 0);
ALTER TABLE menu_items ADD COLUMN handling_flags_json TEXT;
ALTER TABLE menu_items ADD COLUMN lead_time_minutes INTEGER;

CREATE TABLE IF NOT EXISTS food_safety_incidents (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  reason TEXT NOT NULL,
  stop_sale INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved')),
  reported_by TEXT NOT NULL REFERENCES users(id),
  resolved_by TEXT REFERENCES users(id),
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_food_safety_incidents_restaurant
  ON food_safety_incidents (restaurant_id, environment, status);
