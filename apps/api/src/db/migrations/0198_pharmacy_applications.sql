-- Applications never grant access. Only a staff decision can add a pharmacy approval.
CREATE TABLE IF NOT EXISTS pharmacy_applications (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  applicant_id TEXT NOT NULL REFERENCES users(id),
  licence_number TEXT NOT NULL,
  image_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','returned')),
  feedback TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by TEXT,
  reviewed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_pending_store ON pharmacy_applications(store_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS pharmacy_store_history ON pharmacy_applications(store_id, submitted_at DESC);
