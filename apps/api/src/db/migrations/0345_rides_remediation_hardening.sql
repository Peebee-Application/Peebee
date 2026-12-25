-- Rides remediation hardening (Phase B & C):
-- Per-world isolation for owner-driver agreements and rent obligations.
-- Code uses hasColumn() checks so this migration is strictly backwards-compatible
-- before it is manually applied to live D1.

ALTER TABLE driver_requests ADD COLUMN environment TEXT NOT NULL DEFAULT 'live';
ALTER TABLE vehicle_assignments ADD COLUMN environment TEXT NOT NULL DEFAULT 'live';
ALTER TABLE vehicle_assignments ADD COLUMN rent_paid_total_sandbox INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_driver_requests_env ON driver_requests(environment, owner_id, status);
CREATE INDEX IF NOT EXISTS idx_vehicle_assignments_env ON vehicle_assignments(environment, driver_id, status);
