-- Peebee Care: Doctors & Nurses proximity discovery, profession classification, and geo indexing.
-- Additive and guarded via hasColumn("care_practitioners", "profession") in application code.

ALTER TABLE care_practitioners ADD COLUMN profession TEXT NOT NULL DEFAULT 'doctor';

CREATE INDEX IF NOT EXISTS idx_care_facilities_geo ON care_facilities(latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_care_practitioners_profession ON care_practitioners(profession, verification_status);
