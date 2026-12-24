# School platform fee: explicit sandbox settlement
Institution subscriptions are separate from tuition, course sales, Classroom Connect, and learner credentials. Admin maintains institution-wide, per-student or hybrid pricing and can override individual school terms. Prices, periods, included places, trials and grace are frozen when the school accepts an offer. The active enrolled roster is counted once per school and learner reference, regardless of class attendance or term. Late admissions and withdrawals affect the next forecast, not an acknowledged forecast. The work uses fictional staggered February intakes; partner calendars are not assumed.

## Pilot flow
1. Admin enables proposals and approved school readiness. Sandbox settlement is a separate default-off policy.
2. School accepts an offer, starts recurring forecasts, freezes and acknowledges each due forecast. Acknowledgement itself never moves funds.
3. Current school owner alone explicitly approves the exact amount for a current acknowledged cycle within its grace window. A positive charge uses the existing personal **sandbox** wallet's activation, freeze, sufficient funds and atomic ledger protections. Zero-charge cycles record a receipt without a debit. No recurring automatic debit.
4. The receipt and debit share one atomic transaction; the receipt is unique per cycle. Identical retries retrieve it, stale amounts/revisions fail, and the ledger is reconciled by environment, owner, amount and idempotency key. The Admin and owner views show a receipt or a reconciliation warning.
5. No school or learner access is granted, no tuition invoice, no teacher payment, no real money. Cancelled/expired forecasts require separate review. School funds, external rails, refund workflow and live entitlement/operational activation require further decisions and approval.

Manual D1 migration: `0318_school_subscription_sandbox_settlement.sql`. Until present, forecasting continues and settlement is unavailable. Do not activate or apply live manually as part of deployment.
