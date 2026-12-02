-- Migration 0183: Fix quotes. A posted Fix job can keep the customer's answers, a voice note
-- and a finish code. APPLY BY HAND. Until it lands, posting still works: answers stay in the
-- job details, and finish codes and voice notes wait for this migration.
--
-- Nothing here changes Clean or Laundry. Existing Fix catalogue rows are left as they are.

ALTER TABLE work_jobs ADD COLUMN finish_code TEXT;
ALTER TABLE work_jobs ADD COLUMN voice_note_key TEXT;
ALTER TABLE work_jobs ADD COLUMN fix_brief TEXT;

-- Mechanic is a Fix trade in the customer flow. Providers opt into it like any other service.
INSERT OR IGNORE INTO work_services (id, type, category, name, description, pricing_mode, unit_label, unit_price_ugx, callout_fee_ugx, min_quantity, max_quantity, sort_order, active) VALUES
  ('wsv_fix_mechanic', 'fix', 'mechanic', 'Mechanic', 'Vehicle repair near you. You compare quotes and pay only when you choose a pro.', 'quote', 'job', 0, 0, 1, 1, 35, 1);
