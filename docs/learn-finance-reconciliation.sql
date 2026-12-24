-- READ ONLY: Run against an authorized, current database or read-only export.
-- Output contains aggregate counts and sums only, not PII or payment references.
-- A missing proof is a review candidate, NOT proof of fraud. Do not reverse,
-- grant/revoke, disburse, or edit historical balances using this report alone.
-- Compare with actual checkout-provider settlements and immutable ledger history.
-- Requires migrations 0111, 0161, 0207 and the earlier wallet environment schema.

-- Classic enrollment: historical incomplete admission can represent an unknown
-- interrupted charge. Never auto-reclaim a pending row and debit again.
SELECT 'legacy_pending_enrollments' AS check_name, COUNT(*) AS affected,
       COALESCE(SUM(price_paid_ugx), 0) AS recorded_value_ugx
FROM edu_enrollments WHERE status = 'pending';

-- Non-live enrollment in the shared legacy relation must not unlock live access.
SELECT 'nonlive_classic_enrollment' AS check_name, COUNT(*) AS affected,
       COALESCE(SUM(price_paid_ugx), 0) AS recorded_value_ugx
FROM edu_enrollments WHERE environment <> 'live' AND status = 'active';

-- A prior partial failure could have increased an invoice without its receipt.
-- Sandbox receipts do not constitute a live fee payment. Also detect receipts
-- recorded without an equivalent invoice update.
WITH live_receipts AS (
  SELECT invoice_id, SUM(amount_ugx) AS amount FROM edu_fee_payments
  WHERE environment = 'live' GROUP BY invoice_id
)
SELECT 'classic_invoice_receipt_discrepancy' AS check_name, COUNT(*) AS affected,
       COALESCE(SUM(ABS(i.paid_ugx - COALESCE(r.amount,0))),0) AS discrepancy_ugx
FROM edu_fee_invoices i LEFT JOIN live_receipts r ON r.invoice_id=i.id
WHERE i.paid_ugx <> COALESCE(r.amount,0);

-- AI Learn completed transactions with no exactly linked, live wallet debit.
-- Legacy legitimate purchases may not have deterministic IDs. Verify externally
-- rather than assuming missing proof is an invalid transaction.
SELECT 'ai_completed_without_linked_live_wallet_proof' AS check_name,
       COUNT(*) AS affected, COALESCE(SUM(t.gross_amount),0) AS recorded_value_ugx
FROM learn_transactions t
LEFT JOIN wallet_ledger w ON w.id = 'wl_' || t.id AND w.user_id = t.buyer_id
  AND w.amount = -t.gross_amount AND w.type='order_payment' AND w.environment='live'
WHERE t.status='completed' AND t.gross_amount > 0
  AND (t.payment_method<>'wallet' OR w.id IS NULL);

-- Historical available balance above the newly provable net amount, accounting
-- for pending/processing/paid withdrawals. Never automatically move money.
WITH earned AS (
  SELECT t.creator_id AS user_id, SUM(t.creator_net) AS net
  FROM learn_transactions t JOIN wallet_ledger w
  ON w.id='wl_'||t.id AND w.user_id=t.buyer_id AND w.amount=-t.gross_amount
    AND w.type='order_payment' AND w.environment='live'
  WHERE t.status='completed' AND t.payment_method='wallet' GROUP BY t.creator_id
), withdrawn AS (
  SELECT user_id,SUM(amount) AS total FROM learn_payout_requests
  WHERE status IN ('pending','processing','paid') GROUP BY user_id
), review AS (
  SELECT MAX(0, cw.available_balance - MAX(0,COALESCE(e.net,0)-COALESCE(p.total,0))) AS excess
  FROM learn_creator_wallets cw LEFT JOIN earned e ON e.user_id=cw.user_id
  LEFT JOIN withdrawn p ON p.user_id=cw.user_id
)
SELECT 'ai_available_above_linked_proof' AS check_name, COUNT(*) AS affected,
       COALESCE(SUM(excess),0) AS review_value_ugx FROM review WHERE excess>0;
