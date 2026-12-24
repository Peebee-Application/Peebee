# Learn finance verification before paid activation

The accompanying SQL report is **read-only**. It highlights legacy pending enrollments, non-live enrollment records, invoice/receipt discrepancies, AI Learn purchases without a deterministic linked live-wallet debit, and available creator balances above the deterministically linked amount. It returns aggregate figures, not individual records.

These are review candidates, not automatic refund or correction instructions. Older legitimate payments can lack the new receipt linkage. Run only on an authorized database/export; separately obtain the original checkout-provider settlements, compare transaction IDs, amounts/currencies, buyer/course and payout status, and reconcile receipts and entitlements with an independent finance reviewer. Record the review evidence before any separately authorized change. Do not infer a payment from client-supplied references or from an enrollment flag. Do not re-charge an old pending enrollment.

No production report was run while developing this script. A synthetic fixture verifies its read-only behavior. Paid Deep Learn and unverified external checkout must remain disabled pending reconciliation and controlled true payment acceptance.
