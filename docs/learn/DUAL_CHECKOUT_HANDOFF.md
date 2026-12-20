# Peebee Learn: dual checkout implementation handoff (NOT LIVE)

Status: investigation and implementation design only. No production payment change, migration application, verified checkout, Android test purchase or release has occurred.

## Baseline and collaboration

- Start ref: `origin/main` at `9797c344bb9ffbaea69d19789e5617b123428d0f` (2026-12-19).
- Read `AGENTS.md` and `COLLABORATION.md`. This branch was created via the GitHub API because the execution environment cannot reach GitHub via Git and cannot create a physical Git worktree. On a terminal-connected development machine, fetch origin and create the separate `codex/learn-dual-checkout` worktree before implementation. Do not overwrite any other worktree.
- Overlap: open PR #603 adds the original customer `/learn/checkout` and wallet/Mobile Money rails and will need deliberate conflict review; PR #376 is a Learn product plan. PR #747 covers Android/Play account deletion compliance. Other financial work may affect the payment/ledger paths. Confirm current PR states before coding.

## Existing Learn flow map

There are **two generations of Learn course records** and both require an intentional compatibility decision; do not assume `edu_courses` and `learn_courses` are interchangeable.

1. **Legacy schools and authored course flow**: `apps/api/src/education/learning.ts` has `POST /courses/:id/enroll`, `GET /enrollments`, school-pass access, and wallet-debit enrollment. `education/sales.ts` buys bundles and passes with `chargeAndPayOut` in `education/payments.ts`, which immediately credits the educator provider wallet. `education/creator-commerce.ts` creates `edu_creator_purchases`, settles wallet credits and `edu_enrollments`, and processes seller-triggered refunds; `creator-routes.ts` handles paid course publication. The existing refund path revokes an enrollment if its `edu_publication_access.source` equals the refunded purchase, rather than checking all other valid purchase sources.
2. **New Learn Studio flow**: migrations `0207_learn_ai_studio.sql`, `0208_peebee_course_studio.sql`, `0210_learn_explorer_and_provider_studio.sql` define `learn_courses`, `learn_transactions`, `learn_enrollments`, `learn_creator_wallets`, and provider/admin publishing. `apps/api/src/learn-studio/routes.ts` exposes `POST /checkout`, `GET /creator/earnings` and learner enrollment. `learn-studio/service.ts::processLearnCheckout()` currently marks **Mobile Money and card payments completed without contacting or verifying a provider**, and immediately increases an educator's available balance. This is **not** an acceptable existing verified Mobile Money checkout. Its `payment_ref` reuse path also fails to check that the transaction belongs to the requesting buyer/course. Fix these hazards before enabling checkout. `learn-studio/entitlements.ts::hasCourseEntitlement()` grants based on existing enrollment paid flag or completed transactions, not an authoritative multi-source entitlement.
3. **Customer web / Capacitor**: `apps/customer/app/learn/my/page.tsx` renders `edu_enrollments`. `apps/customer/app/learn/course/[id]/page.tsx` routes versioned publications to `/learn/study/[id]` and has direct enrollment actions. Open PR #603 introduces `/learn/checkout` (not on main). `apps/customer-mobile/capacitor.config.ts` sets Android application ID `online.peebee.customer`; `android/app/src/main/AndroidManifest.xml` has no verified HTTPS App Link filter yet. `android/app/build.gradle` does not currently depend on the Play Billing Library.
4. **Refunds / earnings**: the legacy educator wallet is paid before refund reconciliation; the newer `learn_creator_wallets.available_balance` is credited before off-platform payment verification. No safe channel-specific fee breakdown or Play refund/revocation synchronization was located in the inspected paths.
5. **Language / narration**: preserve existing English-only Customer rollout and separate narration-readiness controls; these are independent of checkout.

## Required architecture and guardrails

- Introduce an explicit, immutable **sale channel** (`web_momo` or `google_play`), a provider proof record and an immutable per-transaction split/fee/tax snapshot; keep legacy records and existing negotiated terms untouched. Use separate sale intents, payments, refund adjustments, and a `(user_id, canonical_course_id)` entitlement derived from all valid purchases, free enrollment, and applicable passes. Unique provider proof keys and state transitions must make retries/callbacks safe; refunding one purchase must not revoke a second valid source.
- Avoid creating new web checkout pages inside the Play package. The Google Play artifact must support Play Billing only for paid digital courses, including bundles and passes if they are offered. Server endpoints must not trust client-provided channel or payment success; use server-authoritative purchase verification and prevent Android web-view/bundled JS bypass. Keep existing checkout for physical goods.
- **Web**: independently establish a verified provider-initiated Mobile Money payment, verify amount, currency, reference, status and owner against the provider server-side (not a client redirect or unverified callback), then grant course access with the *same Peebee account*. Educator Studio's public course link is a discoverability tool only; copy/share must exist on web, not in the Play app. The post-payment `Open in Peebee` deep link should use `https://app.peebee.online/learn/study/{courseId}` (adjust only after checking canonical player routing), with HTTPS fallback and Android `autoVerify`, matching `assetlinks.json` signing fingerprints. Never link to checkout in-app.
- **Play**: select the correct Play product identifier from a server-maintained mapping to a canonical course (or appropriate Play product model), launch one-time product billing in the native Android shell, handle pending purchases, restore using `queryPurchasesAsync`, send token to backend, and verify through Google Play Developer API `purchases.productsv2.getproductpurchasev2` for application `online.peebee.customer`, product ID, purchase state and obfuscated Peebee account ID. Tokens are globally unique per app: reject reuse on another account/course. Verify before grant and acknowledge via `purchases.products.acknowledge` with retry tracking only after fulfilled; process RTDN plus Voided Purchases API/refund reconciliation. Never grant pending purchases. Respect Play's acknowledgement deadline.
- **Channel split**: define a gross-price basis and an immutable educator share for each transaction. Proposed web example: UGX 10,000 × 85% = UGX 8,500 educator, UGX 1,500 Peebee before separately agreed processing/tax impact. Proposed Play example: UGX 10,000 × 70% = UGX 7,000 educator, UGX 1,500 nominal Google, UGX 1,500 nominal Peebee **only if** the effective Play fee is actually 15%. Google fees, taxes, conversion, and Mobile Money fees must be reconciled from their actual statements. Admin may set shares and policies with validation and activity logs, defaults disabled until commercial terms approved. Hold educator funds in pending/escrow, not payable available balance, until settled and refund exposure adequately accounted for. Each earnings row must show channel, gross, provider deductions, taxes, commission/split basis, earnings, adjustments and payout state.
- **Migration safety**: D1 migrations are manually applied. Any new schema must be guarded behind a default-off setting or `hasTable/hasColumn`; no existing endpoint may crash when the migration is not applied. Next migration number after inspected main is **0213** (confirm on latest main first).
- **Historical transactions**: keep existing settled purchases and entitlements functioning. Do not alter existing educator contracts or reprice historical transactions silently. Investigate data backfill separately.

## Tests required before requesting review

Automated/API: 1) mocked provider paid web flow grants exact canonical course; 2) same user sees it in Android `My Courses` without duplicate payment; 3) verified Play token grants the exact account/course and restores on new device; 4) pending, failed, tampered product, wrong package/account, replay token and duplicate callbacks rejected or idempotent; 5) Play acknowledge retries; 6) refund/voiding revokes only the affected proof and preserves access if a second valid proof remains; 7) ledger settlement/refund repeatability; 8) UGX 10,000 web and Play split examples; 9) legacy record compatibility; 10) paid digital checkout is not reachable through wallet/embedded web in Play build while rides/delivery/shop checkout remains functional.

Manual: Google Play license test users and test product IDs, Play Billing test cards, Android signing assetlinks verification on test device, app links open owned course (no redirect to checkout), website fallback when app absent, Mobile Money mock in isolated environment. Do not make real payments.

## Decisions and credentials blocking live activation

- Which catalog is canonical for new purchases (`edu_courses` vs `learn_courses`), and supported bundles/passes/certificates?
- Verified Mobile Money provider adapter and escrow settlement/refund flow (do **not** use unverified `processLearnCheckout` as-is).
- Play Console products and account/API permissions, SHA-256 app signing fingerprints, RTDN endpoint and authentication, refund/void synchronization.
- Exact negotiated creator contracts and legacy terms, statutory taxes, Google fee tier eligibility, currency treatment, processing-fee allocation, refund/chargeback reserve, payout hold policy.
- Explicit Admin go-live authorization after end-to-end testing, migration confirmation, and Play policy review.

## Official reference points checked 2026-12-19

- https://developer.android.com/google/play/billing/integrate
- https://developer.android.com/google/play/billing/lifecycle/one-time
- https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.productsv2/getproductpurchasev2
- https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.products/acknowledge
- https://support.google.com/googleplay/android-developer/answer/9858738

**No live checkout is implemented by this handoff.** This document is an implementation map, not a substitute for code and tests.
