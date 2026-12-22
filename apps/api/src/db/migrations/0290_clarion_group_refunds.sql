-- Full, once-only refund of a settled membership. No debit without payer request, original beneficiary consent, and staff review.
CREATE TABLE IF NOT EXISTS clarion_group_refunds (
 membership_id TEXT PRIMARY KEY REFERENCES clarion_group_paid_memberships(id),
 reason TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','consented','refunded')),
 requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 consented_at TEXT,
 reviewed_by TEXT REFERENCES users(id),
 review_reason TEXT,
 refunded_at TEXT
);
