-- Laundry journey fixes: optional return address (NULL means same as pickup),
-- rider payouts already taken from the held ride fees, and parcel-leg links
-- so the rider radar can show a laundry card (bag count, pickup or return).

ALTER TABLE laundry_orders ADD COLUMN return_address TEXT;
ALTER TABLE laundry_orders ADD COLUMN return_area TEXT;
ALTER TABLE laundry_orders ADD COLUMN return_lat REAL;
ALTER TABLE laundry_orders ADD COLUMN return_lng REAL;

ALTER TABLE laundry_orders ADD COLUMN pickup_rider_paid_ugx INTEGER NOT NULL DEFAULT 0;
ALTER TABLE laundry_orders ADD COLUMN delivery_rider_paid_ugx INTEGER NOT NULL DEFAULT 0;

ALTER TABLE orders ADD COLUMN laundry_job_id TEXT;
ALTER TABLE orders ADD COLUMN laundry_leg TEXT CHECK (laundry_leg IN ('pickup', 'delivery'));

CREATE INDEX IF NOT EXISTS idx_orders_laundry_job ON orders(laundry_job_id) WHERE laundry_job_id IS NOT NULL;
