# Deep Learn fixed-term access — deployment gates

This change prepares server-verified fixed-term web passes for Deep Learn. A pass is independent of provider course purchases and Provider Studio; it never renews automatically. Quotas, price, validity and availability are Admin settings. Both paid generation and web checkout default off, the price defaults to zero, and the standalone web wallet checkout additionally requires the deployment readiness variable `LEARN_DEEP_WEB_CHECKOUT_READY=true`. **Do not set that variable or enable the Admin controls as part of a routine code deployment.**

## What is connected

- A confirmed, current price and duration, explicit consent, client request key, one active pass per user, and verified primary wallet debit/receipt in one atomic D1 batch.
- Existing wallet activation, freeze and balance checks. Replay uses the original user-scoped receipt; simultaneous requests cannot purchase twice.
- Access is verified against the matching negative live wallet ledger entry, receipt state and dates; no trial or sandbox receipt grants paid access. Refunded/revoked/expired passes cannot generate new paid courses. Existing learner-created courses remain readable.
- Active learners can select Deep Learn in the shared learner interface (not a Studio). The separate paid course generation route uses its own daily and global allowances. Tutor remains separately gated by the approved capped model setting.
- A separate standalone web purchase UI surfaces only on `https://learn.peebee.online`; the native Customer flow does not advertise or link to web payment.

## Required before activation

1. Apply migration `0296_learn_deep_pass_receipts.sql` only with explicit production database approval. No migration is applied by deployment. Missing tables or ledger proof columns fail closed.
2. Finance review: reconcile current historical Learn payments, demonstrate controlled refunds and receipt/ledger reconciliation, approve the exact price, duration, model budgets and terms. This patch does **not** provide a refund operator workflow or move real money in tests. No real purchases or financial settings changes during release checks.
3. Google Play: in-app digital education purchases generally use Play Billing unless an applicable policy exception or authorized program is demonstrated. Do not use embedded web checkout or in-app redirects to avoid it. Implement genuine Play Billing product/prepaid subscription selection, server verification with the Google Play Developer API, transaction/account binding, acknowledgment idempotency, and expiry/revocation/refund reconciliation before accepting Google payments. Do not activate an Android purchase button in this patch. Reference: [Payments policy](https://support.google.com/googleplay/android-developer/answer/9858738) and [billing security](https://developer.android.com/google/play/billing/security). Browser-only checkout eligibility and terms must be reviewed separately. A browser Origin check is not identity or authorization.
4. Verify a signed-in standalone web purchase-confirmation journey in an isolated test environment; preserve existing Customer and Practice privacy and funds. An actual real-money test needs separate approval. Confirm the Android bundle has no web purchase link or wallet upsell for digital content. Review production ledger and provider model budgets before enabling.

Operational rollout: release safe code with switches OFF, validate database schema separately, verify entitlement negative paths, then use an approved controlled pilot. No payment capability claimed until these gates are satisfied.
