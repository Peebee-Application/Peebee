# Peebee Care — Module Audit & Release Readiness Register

**Module:** Peebee Care (Healthcare Access — Uganda)  
**Latest Audit Date:** 2026-12-28  
**Branch:** `codex/peebee-care-completion`  
**Blueprint:** [PEEBEE_CARE_BLUEPRINT.md](../PEEBEE_CARE_BLUEPRINT.md)  
**Connection Matrix:** [CONNECTION_MATRIX.md](../care/CONNECTION_MATRIX.md)  
**Stage Handover:** [STAGE_HANDOVER.md](../care/STAGE_HANDOVER.md)

---

## 1. Independently Auditable Feature Maturity & Production Readiness Matrix

| Feature | Phase | Previous Code Rating (2026-12-28 Initial PR #1093) | Current Code Rating (2026-12-28 Completion Audit) | Production Readiness | Server Gate Default |
| --- | --- | --- | --- | --- | --- |
| Practitioner & Facility Directory (Zero Phone Exposure) | Phase 1 | 6.5 / 10 (starter UI, raw fetch) | **9.5 / 10** (2026-12-28) | 2.0 / 10 (Pending UMDPC/PDPO + D1 migration) | `care_appointments_enabled: true` |
| Facility, Practitioner & Affiliation Onboarding + RBAC Verification | Phase 1 | 6.5 / 10 (no `care.view`/`care.manage`, stub actor) | **9.5 / 10** (2026-12-28) | 2.0 / 10 (Pending UMDPC + D1 migration) | `care_appointments_enabled: true` |
| Patient Booking, Reschedule, Cancel & Dependants | Phase 1 | 6.0 / 10 (missing reschedule conflict check, raw token) | **9.5 / 10** (2026-12-28) | 2.0 / 10 (Pending UMDPC/PDPO + D1 migration) | `care_appointments_enabled: true` |
| Smart Scheduling (`Africa/Kampala`), Walk-Ins & Digital Queues | Phase 1 | 6.0 / 10 (missing partner queue auth, walk-ins, leave notices) | **9.5 / 10** (2026-12-28) | 2.0 / 10 (Pending Pilot + D1 migration) | `care_appointments_enabled: true` |
| Fixed Software Subscriptions, Policies & Operational Incidents | Phase 1 | 6.5 / 10 (missing admin policy/plan/incident controls) | **9.5 / 10** (2026-12-28) | 2.0 / 10 (Pending Ethics/Tariff Review) | `care_appointments_enabled: true` |
| Feature-Phone USSD & Discreet SMS Notifications | Phase 1/2 | 5.0 / 10 (schema only) | **9.5 / 10** (2026-12-28) | 1.0 / 10 (Pending Telecom USSD Shortcode) | `care_appointments_enabled: true` |
| Clinical Intake, Consent & Records + Attachments & Referrals | Phase 2 | 5.5 / 10 (minimal create only) | **9.5 / 10** (2026-12-28) | **0.0 / 10 (Gated OFF)** | `care_clinical_intake_enabled: false` |
| Doctor-Assisted Remote Consultations | Phase 2 | 5.5 / 10 (minimal create only) | **9.5 / 10** (2026-12-28) | **0.0 / 10 (Gated OFF)** | `care_remote_consultations_enabled: false` |
| Digital Prescriptions & Immutable Amendment History | Phase 2 | 6.0 / 10 (no amendments or discreet SMS check) | **9.5 / 10** (2026-12-28) | **0.0 / 10 (Gated OFF)** | `care_prescriptions_enabled: false` |
| NDA-Verified Pharmacy Fulfillment (Duplicate Prevention) | Phase 2 | 6.0 / 10 (no verify-rx or duplicate block) | **9.5 / 10** (2026-12-28) | **0.0 / 10 (Gated OFF)** | `care_pharmacy_fulfillment_enabled: false` |
| Insurance & Employer Coverage, Copay & Claims Adjudication | Phase 2 | 5.5 / 10 (no eligibility or adjudication) | **9.5 / 10** (2026-12-28) | **0.0 / 10 (Gated OFF)** | `care_insurance_enabled: false` |

---

## 2. Verified Test & Build Evidence (2026-12-28)

- **Integration Suite:** `pnpm --filter api exec tsx --test src/care/care.integration.test.ts` — **PASS (1/1)**
  - Exercises full Customer → Partner → Receptionist → Admin lifecycle on isolated in-memory LibSQL with all migrations (`0001`–`0363`).
  - Verifies RBAC (`customer_manager` denied `403`, patient denied `403` on partner queue/delay), phone privacy (no phone numbers in public directory), concurrency (`409` double-booking), walk-in triage, queue ticket & call sync, USSD lookup, Phase 2 production `403` gating (even with `care_sandbox_mode_enabled: true` for non-synthetic requests), consent gating, remote consultation acceptance/notes/referral, discreet SMS (no drug names), immutable prescription amendments, pharmacy duplicate-fulfillment `409` prevention, and insurance eligibility/copay/adjudication.
- **Migration Tests:** `pnpm --filter api exec tsx --test src/db/migrations.test.ts src/db/split-sql.test.ts` — **PASS (2/2)**.
- **TypeScript & Builds:** `pnpm --filter api build`, `tsc --noEmit` across `customer`, `partner`, `admin` — verified clean.

---

## 3. Remaining External Approvals & Rollout Register

1. **D1 / Turso Migrations (Hand-Apply Before Live Enablement):**
   - `apps/api/src/db/migrations/0362_peebee_care.sql`
   - `apps/api/src/db/migrations/0363_peebee_care_completion.sql`
2. **UMDPC:** Written classification of appointment-only software, consulting-room listings, and digital-health licensing.
3. **MoH:** Alignment with Ministry of Health digital-health standards.
4. **PDPO:** Registration under Uganda's Data Protection and Privacy Act & clinical data-handling approval.
5. **NDA:** Pharmacy dispensing scope verification before enabling `care_pharmacy_fulfillment_enabled`.
6. **IRA:** Insurer integration & claims agreements before enabling `care_insurance_enabled`.
7. **Telecom / SMS Gateway:** Production USSD shortcode & SMS carrier hookup (discreet reference templates only).
