# Peebee Care — Stage Checkpoint & Handover Log

**Branch:** `codex/peebee-care-completion` (branched from `origin/main` `353c955`)  
**Started:** 2026-12-28

## Stage 1 — Foundation (Repair & Conventions)
- **Changes:**
  - Resolved all 34 TypeScript errors in `apps/api/src/care/routes.ts` (`newId("care")`, `z.record(z.string(), ...)`, typed `RequestUser`).
  - Added `care.view` and `care.manage` to `packages/shared/src/permissions.ts` (`super_admin`, `operations_manager`, `compliance_manager`, `support_manager` read-only).
  - Wired `requirePermission("care.view" | "care.manage" | "settings.manage")` and real `RequestUser` actor in `logActivity` across all Care admin routes.
  - Gated `/care` Admin nav item with `visible: can("care.view")`.
  - Audited `0362_peebee_care.sql` (preserved untouched for backward compatibility) and added idempotent `0363_peebee_care_completion.sql` for indexes, clinical attachments, referrals, prescription amendment history, and USSD session support.
  - Preserved all Phase 2 clinical feature gates OFF by default.
- **Verification:** `pnpm --filter api exec tsc --noEmit`, `pnpm --filter api build`, `migrations.test.ts`, `split-sql.test.ts`, `care.integration.test.ts`.

## Upcoming Stages
- **Stage 2 — Skeleton:** Complete connection matrix, create shared typed `care-client.ts` wired into `createApiClient`, connect Customer/Partner/Admin screens to real API responses with loading/empty/error/retry states, remove mock/placeholder data, make Care discoverable in Customer/Partner/Admin navigation & search.
- **Stage 3 — Structure:** Complete all Phase 1 workflows end-to-end across Customer, Partner, and Admin (profiles, booking, dependants, confirmation, decline with reason, reschedule, cancel, walk-ins, queue desk, urgent triage, delays/absence, subscriptions & invoices, policies & compliance).
- **Stage 4 — Body:** Complete all Phase 2 clinical, records, remote consultation, prescriptions, NDA pharmacy fulfillment, insurance/employer claims, and USSD/discreet SMS workflows — fully tested with synthetic data while server-gated OFF in production.
- **Stage 5 — Clothes:** Peebee design system polish, accessibility, low-bandwidth UX, security & concurrency regression tests, full builds (`api`, `customer`, `partner`, `admin`), and Audit Control Centre update.
