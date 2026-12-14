-- Pickup confirmations for combined shopping deliveries.
CREATE TABLE IF NOT EXISTS bundle_pickup_confirmations (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  collected_at TEXT NOT NULL DEFAULT (datetime('now'))
);
