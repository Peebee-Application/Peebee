-- Pickup confirmations for combined shopping deliveries.
CREATE TABLE IF NOT EXISTS bundle_pickup_confirmations (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  collected_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bundle_delivery_issues (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  bundle_id TEXT NOT NULL REFERENCES orders(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('delay', 'unavailable')),
  item_id TEXT REFERENCES list_items(id),
  unavailable_quantity INTEGER CHECK (unavailable_quantity IS NULL OR unavailable_quantity > 0),
  detail TEXT NOT NULL,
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
