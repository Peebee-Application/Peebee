-- Only repair the precise historical cancellation defect: a linked live
-- Stay reservation cancelled by a recorded initial wallet refund, before
-- arrival, without any physical handover. Leave ambiguous cases untouched.
UPDATE stay_intervals
SET status='released'
WHERE status='confirmed' AND EXISTS (
  SELECT 1 FROM space_bookings b
  JOIN stay_checkout_intents i ON i.id=b.id AND i.listing_id=b.space_id
  JOIN spaces s ON s.id=b.space_id
  JOIN space_events p ON p.booking=b.id AND p.id='receipt_'||b.id AND p.kind='payment'
  JOIN space_events r ON r.booking=b.id AND r.id='settle_'||p.id AND r.kind='refund'
  WHERE b.id=stay_intervals.id AND b.space_id=stay_intervals.listing_id
    AND b.status='cancelled' AND s.cluster='stay' AND s.environment='live' AND i.environment=s.environment
    AND i.guest_id=b.customer AND i.host_id=s.owner_id
    AND json_extract(p.payload,'$.method')='Wallet'
    AND CAST(json_extract(r.payload,'$.amount') AS INTEGER)=CAST(json_extract(p.payload,'$.amount') AS INTEGER)
      -CAST(json_extract(p.payload,'$.deposit') AS INTEGER)
    AND unixepoch(r.recorded_at)*1000+999 < b.starts
    AND EXISTS (SELECT 1 FROM ledger_transactions t
      JOIN ledger_entries e ON e.transaction_id=t.id JOIN ledger_accounts a ON a.id=e.account_id
      WHERE t.kind='space_escrow_refund' AND t.environment='live' AND t.reference_type='space_booking'
        AND t.reference_id=b.id AND t.idempotency_key='space-refund:'||p.id
        AND a.owner_type='customer' AND a.owner_id=b.customer AND a.purpose='wallet' AND a.environment='live'
        AND e.amount=CAST(json_extract(r.payload,'$.amount') AS INTEGER)
        AND (SELECT sum(amount) FROM ledger_entries WHERE transaction_id=t.id)=0)
    AND NOT EXISTS(SELECT 1 FROM space_events h WHERE h.booking=b.id AND h.kind IN ('intake','release'))
);
-- Existing booking history retained. Cancelled bookings no longer carry reusable access.
UPDATE space_bookings SET access_json=NULL WHERE status='cancelled' AND access_json IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM space_events i WHERE i.booking=space_bookings.id AND i.kind='intake');
CREATE INDEX IF NOT EXISTS spaces_pending_cases ON space_events(booking,kind,confirmed_at);
-- Overdue, unresolved goods cannot be treated as free capacity. This also
-- protects sandbox confirmation and extension paths, independently of the API.
CREATE TRIGGER IF NOT EXISTS spaces_overdue_custody_guard
BEFORE UPDATE OF status,ends ON space_bookings
WHEN NEW.status='confirmed' AND EXISTS (
  SELECT 1 FROM spaces s JOIN space_bookings b ON b.space_id=s.id
  WHERE s.id=NEW.space_id AND s.cluster='storage' AND b.id<>NEW.id
    AND b.status='confirmed' AND b.ends<=unixepoch()*1000
    AND EXISTS(SELECT 1 FROM space_events i WHERE i.booking=b.id AND i.kind='intake')
    AND NOT EXISTS(SELECT 1 FROM space_events r WHERE r.booking=b.id AND r.kind='release' AND r.confirmed_at IS NOT NULL)
)
BEGIN SELECT RAISE(ABORT,'space_outstanding_custody'); END;
