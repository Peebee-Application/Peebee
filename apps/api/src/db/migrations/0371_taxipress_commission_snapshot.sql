-- Audit 08 (TP-DA01): snapshot TaxiPress commission rules at booking time so later settings changes never retroactively alter operator settlement at boarding.
ALTER TABLE taxipress_bookings ADD COLUMN commission_snapshot_json TEXT;
