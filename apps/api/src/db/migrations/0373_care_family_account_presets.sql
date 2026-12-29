-- Per-account preset operating modes for Family Care Accounts:
--   - medical_only: strictly verified clinics/hospitals/labs/pharmacies (no withdrawals)
--   - approval_required: manager approval / withdrawal request required (default)
--   - free_withdraw: beneficiary can withdraw directly to Wallet, MTN MoMo, Airtel Money, or Purpose Account (no request needed)
--   - purpose_account_only: beneficiary can move funds directly to a Peebee-only monitored Purpose Account (no request needed, no cash-out)

ALTER TABLE care_family_wallets ADD COLUMN withdrawal_mode TEXT NOT NULL DEFAULT 'approval_required';
ALTER TABLE care_family_wallets ADD COLUMN direct_withdraw_limit_ugx INTEGER;
