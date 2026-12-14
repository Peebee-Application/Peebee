-- Pickup confirmations for combined shopping deliveries.
CREATE TABLE IF NOT EXISTS bundle_pickup_confirmations (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  valid INTEGER NOT NULL DEFAULT 1,
  collected_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bundle_delivery_issues (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  bundle_id TEXT NOT NULL REFERENCES orders(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('delay', 'unavailable')),
  item_id TEXT, -- immutable reference, even after removing a cancelled line
  unavailable_quantity INTEGER CHECK (unavailable_quantity IS NULL OR unavailable_quantity > 0),
  detail TEXT NOT NULL,
  funding_approved_by TEXT REFERENCES users(id),
  refund_review TEXT CHECK(refund_review IN ('proportional','item_discount')),
  reviewed_by TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'waiting', 'resolved')),
  no_response_action TEXT CHECK (no_response_action IS NULL OR no_response_action IN ('return_store', 'approved_holding', 'support')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bundle_issue_open ON bundle_delivery_issues(order_id) WHERE status IN ('pending', 'waiting');
CREATE INDEX IF NOT EXISTS idx_bundle_issues_bundle ON bundle_delivery_issues(bundle_id, status);

CREATE TABLE IF NOT EXISTS bundle_custody_returns (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  issue_id TEXT NOT NULL REFERENCES bundle_delivery_issues(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'received')),
  received_by TEXT REFERENCES users(id),
  received_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bundle_custody_active ON bundle_custody_returns(order_id) WHERE status = 'requested';

-- Preserve the checkout-time allocation even if a promotion changes later.
CREATE TABLE IF NOT EXISTS bundle_item_discount_allocations (
  item_id TEXT PRIMARY KEY REFERENCES list_items(id),
  order_id TEXT NOT NULL REFERENCES orders(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  gross_amount INTEGER NOT NULL CHECK (gross_amount >= 0),
  proportional_discount INTEGER NOT NULL CHECK (proportional_discount >= 0 AND proportional_discount <= gross_amount),
  specific_discount INTEGER NOT NULL CHECK (specific_discount >= 0 AND specific_discount <= gross_amount),
  specific_free_units INTEGER NOT NULL DEFAULT 0 CHECK (specific_free_units >= 0 AND specific_free_units <= quantity)
);
CREATE INDEX IF NOT EXISTS idx_bundle_item_discounts_order ON bundle_item_discount_allocations(order_id);

CREATE TABLE IF NOT EXISTS bundle_resolutions (
  issue_id TEXT PRIMARY KEY REFERENCES bundle_delivery_issues(id),
  decision TEXT NOT NULL CHECK(decision IN ('refund','separate')),
  refund INTEGER NOT NULL CHECK(refund>=0),
  funded_order TEXT REFERENCES orders(id),
  reserve INTEGER NOT NULL CHECK(reserve>=0),
  separate_order TEXT REFERENCES orders(id),
  separate_reserve INTEGER NOT NULL DEFAULT 0 CHECK(separate_reserve>=0),
  customer_charge INTEGER NOT NULL CHECK(customer_charge>=0),
  actor_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bundle_reserve ON bundle_resolutions(funded_order);

CREATE TABLE IF NOT EXISTS bundle_return_payments (
  issue_id TEXT PRIMARY KEY REFERENCES bundle_delivery_issues(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL CHECK(amount>=0),
  minutes INTEGER NOT NULL CHECK(minutes>=0),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bundle_separate ON bundle_resolutions(separate_order);

CREATE TABLE IF NOT EXISTS bundle_wait_payments (
  bundle_id TEXT NOT NULL REFERENCES orders(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  minutes INTEGER NOT NULL CHECK(minutes>0),
  amount INTEGER NOT NULL CHECK(amount>0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(bundle_id,rider_id)
);
CREATE INDEX IF NOT EXISTS idx_bundle_wait_due ON bundle_delivery_issues(status,kind,bundle_id,rider_id);
