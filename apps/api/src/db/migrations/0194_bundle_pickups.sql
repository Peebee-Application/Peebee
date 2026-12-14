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
  detail TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'waiting', 'resolved')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bundle_issue_open ON bundle_delivery_issues(order_id) WHERE status IN ('pending', 'waiting');
CREATE INDEX IF NOT EXISTS idx_bundle_issues_bundle ON bundle_delivery_issues(bundle_id, status);
