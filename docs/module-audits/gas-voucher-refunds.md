# Gas voucher refunds and receipts (audit 30)

## Reviewed rollout

Apply `apps/api/src/db/migrations/0214_gas_voucher_refunds.sql` through the standard reviewed migration workflow, not an application deploy. Until all three fields exist, existing voucher behavior is preserved, apart from truthful immediate refund reporting and atomic receipt creation. The refund queue is enabled only when the migration is complete.

Each newly issued voucher remembers whether it held a rider-wallet or customer-wallet balance, in the voucher's own live or sandbox environment. Closing the voucher or recording a partial dispense records the amount due in the same database write. The scheduled expiry sweep and normal in-app reads settle each outstanding credit atomically with its posted marker. Customer-wallet credits also write a ledger entry in that batch. A historical active voucher may not identify its original wallet; when it closes, leave its balance pending and reconcile from the original hold evidence. Do not infer the wallet from a current role or rerun a credit already posted. Historical closed vouchers and their balances are not rewritten.

## Staging checklist

- Use only seeded wallets and mocked payments. Have a mock credit fail during cancel, expiry, and partial use. Show pending until posted; repeat the sweep and verify a single credit to the original wallet and environment.
- At UGX 5,200/L enter UGX 10,000 and confirm the receipt remains UGX 10,000. Change the price before confirmation and verify a second review, not a silent repricing.
- Simulate a lost success response, reopen the same code as the original attendant, and confirm the existing receipt displays a do-not-dispense warning. Do not pump again.
- Verify one authenticated attendant and manager per outlet, both hosted and standalone. Compare Kampala-day totals across midnight and clear Practice versus live history. Off-duty staff can reopen completed receipts but cannot accept new fuel work.
- Verify the rider's history and the attendant's Pending status on signed Android. No station-market payout or payment provider changes are included.
