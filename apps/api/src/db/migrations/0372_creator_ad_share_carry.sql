-- Retain sub-UGX creator ad-share remainders (thousandths of a shilling) across settlements (Audit 24 STU-DA01).
ALTER TABLE creator_balances ADD COLUMN ad_share_carry_milli INTEGER NOT NULL DEFAULT 0;
