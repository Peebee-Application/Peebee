# SACCO checkout policy status

This is a sandbox-only foundation. It does not enable live payments.

Migration 0337_sacco_checkout_policy.sql must be applied manually before
editing policies. Existing behavior remains in place when the migration is
absent or no policy is set. Group policies override the product-wide policy.
The policy applies to new contributions. Existing obligations can still be
reconciled and repaid through their original workflow.

Circle digital collections use the existing Peebee wallet/provider flow.
Circle cash is the existing sandbox offline cash claim and independent review
workflow. It does not create digital shares, increase the digital pool or
settle a digital loan. The current UI does not yet provide a single checkout
for both rails. Rider RSLA records external cash and external MoMo handovers;
its MoMo record is not a verified Peebee payment. Digital Rider settlement
cannot be enabled by this policy.

## Remaining work

- Implement a shared checkout with rail selection and display the effective
  policy to members. Cash must follow a separately reconciled cash lifecycle.
- Design and implement Rider digital custody, provider verification, wallet
  debits and credits, independent approvals, liquidity, reversals and closeout.
- Implement Circle cash cycle accounting and payout workflows without merging
  cash with digital funds.
- Test policy changes against pending obligations, authorization, concurrent
  retries and offline sync. Verify provider evidence and deployment in sandbox.
- Complete operator acceptance before any live financial activation.
