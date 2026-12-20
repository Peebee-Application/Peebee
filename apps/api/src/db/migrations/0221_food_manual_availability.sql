-- Record changes to the seller's manual availability separately from profile edits.
ALTER TABLE restaurants ADD COLUMN manual_availability_at TEXT;
