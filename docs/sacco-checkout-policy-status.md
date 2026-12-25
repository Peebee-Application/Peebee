# SACCO sandbox checkout policy

Reviewed migration `0337_sacco_checkout_policy.sql` is additive for the current
production schema (the draft table was absent at the read-only baseline).
If an earlier draft was applied elsewhere, do not drop or replace it:
prepare and verify an additive forward repair. All optional financial gates
remain independent and unchanged. No policy or financial switch is enabled
by migration. No live or Practice policy changes are allowed.

- Global, group and cycle policy revisions are append-only. Lower scopes can
  restrict but never expand a higher-level permission. A reset appends a
  revision instead of deleting history.
- New Circle digital share checkout and cycle-bound offline physical claims
  check the exact policy version and write the acceptance with the request.
  Existing payment IDs and pending obligations continue unchanged. The
  separate non-custodial physical cash statement remains available for
  recording and correcting evidence of handovers; it never credits a
  digital holding or settles a digital loan.
- Rider cash and external MoMo are BOTH non-custodial records. An enabled
  external-record policy requires current consent; it cannot verify a
  provider payment or create wallet credit. Pausing new records preserves
  pending records, repayment, reconciliation and replay.
- Live external Circle collections are blocked until provider evidence includes the exact beneficiary and environment. Existing ambiguous external records stay reviewable. The existing synthetic adapter rejects wrong transaction reference and any supplied mismatched amount/currency; its deterministic success is only Sandbox simulation, not provider proof.
- Administration is restricted to Sandbox, synthetic Rider stages and
  sandbox Circle cycles; unauthorized and cross-world changes are denied.

## Not completed
Full physical-cash cycle custody, reconciled cash share-out, verified Rider
digital custody/settlement, per-provider enabled rails and evidence, fee and
limit snapshots, source-aware provider refunds, live authorization/operating
evidence, real-account acceptance on all platforms and release remain open.
This is not a production-ready shared checkout.

## Containment
Leave financial/live switches off; pause new sandbox contributions using
higher-scope policy. Do not delete or amend payment/consent history. If the
new code must be rolled back, disable new activity first and keep additive
tables, pending records and the original settlement/recovery paths intact.

## Release evidence (25 December 2026)

Baseline reviewed: `04fbb3d5b427aee0fe84f6ccb198644e0e1b00f8`.
PR #978 and #994 are already integrated; do not merge the older stacked
#876/#879/#885/#886 drafts simply to reproduce functionality. The initial
production read-only inspection found all named schema objects for 0322,
0323 and 0339, but no matching filenames in the inspected D1 migration
history. Verify columns, constraints and actual application history before
any migration decision. Neither checkout policy nor synthetic approval
tables existed; there were no live authorization records. 0342 is reserved
by other work; the separate #1005 proposal moves its migration to 0360.
No production writes or notification sends were performed for this review.

Local verification uses the real Hono API and D1-compatible isolated
databases, not Practice mode. The focused command from apps/api:

```sh
node --import tsx --test --test-concurrency=4 \
  src/clarion-circles/*.integration.test.ts \
  src/stages/*.integration.test.ts \
  src/sacco-live/*.test.ts src/sacco-checkout/*.test.ts
```

28 tests passed, including Circle cash/digital isolation; independently
reviewed loan and share-out workflow; member retention and private statements;
provider amount, currency and reference mismatches; Rider external records,
elections, disputes, corrections, installments and closeout; optional features;
policy inheritance, stale consent, incomplete schema and live revocation.
The Circle cash/digital and Rider finance lifecycle tests run in both a
fresh schema and an existing populated database upgraded with 0337. The
upgrade variants obtain role-scoped sessions through the real /v1/auth/login
handler and use the full production Hono app in-process, not a browser or
Practice session. The provider tests use a controlled mock adapter, not a
real provider rail.

Remaining acceptance: full failure injection at all transitions; separate
physical custody cycle vs digital custody contract; real provider proof and
refund evidence; optional verified Rider settlement; signed-in Customer,
Rider and Admin web/mobile/native acceptance with independently approved
synthetic accounts; exact-head CI/security/builds and independent review;
migration dry-run and forward repair; operator authorization. Do not
activate any live capability or execute a financial pilot on this evidence.

Existing production deployment (read-only Cloudflare deployment query):
all four Workers reported a single version serving 100% of traffic.

| Worker | Active version ID |
|---|---|
| peebee-api | `b6e40be6-0a36-46bd-be5b-837ba6662a6f` |
| peebee-customer | `c5798cd7-7b52-4feb-aaae-3771fee63664` |
| peebee-rider | `21aa84b0-94ea-4db8-b0ac-2b507fd04205` |
| peebee-admin | `512576bd-6c43-4878-b575-dc1ae8193c9a` |

[Baseline main CI](https://github.com/Peebee-Application/Peebee/actions/runs/51789119032),
[Cloudflare deploy](https://github.com/Peebee-Application/Peebee/actions/runs/51789119123),
[Provider deploy](https://github.com/Peebee-Application/Peebee/actions/runs/51789119053)
and [iOS build](https://github.com/Peebee-Application/Peebee/actions/runs/51789119081)
succeeded on the baseline Git commit. Worker annotations did not expose a
Git SHA, so these are independently observed active IDs, not proof of exact
source identity. Neither of the SACCO PR updates was deployed.
