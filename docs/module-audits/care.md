# Peebee Care — Module Audit & Release Readiness Register

**Module:** Peebee Care (Healthcare Access — Uganda)  
**Latest Audit Date:** 2026-12-29  
**Live API:** `https://api.peebee.online/v1/care/*` (Phase 1 + Wave 1 deployed; Phase 2/3 clinical flags OFF)  
**Live D1 Migrations Applied:** `0362_peebee_care.sql`, `0363_peebee_care_completion.sql`, `0364_peebee_care_wave1.sql`, `0365_peebee_care_wave2_wave3.sql` (`peebee-api`)  
**Blueprint & Docs:** [PEEBEE_CARE_BLUEPRINT.md](../PEEBEE_CARE_BLUEPRINT.md) · [CONNECTION_MATRIX.md](../care/CONNECTION_MATRIX.md) · [EXPANSION_ROADMAP.md](../care/EXPANSION_ROADMAP.md) · [STAGE_HANDOVER.md](../care/STAGE_HANDOVER.md)

---

## 1. Independently Auditable Feature Maturity & Production Readiness Matrix

| Feature | Phase / Wave | Previous Code Rating (Initial PR #1093) | Current Code Rating (2026-12-29) | Production Readiness | Server Gate Default |
| --- | --- | --- | --- | --- | --- |
| Practitioner & Facility Directory (Zero Phone Exposure) | Phase 1 | 6.5 / 10 | **9.5 / 10** (2026-12-29) | 5.0 / 10 (Live D1 + API smoke-tested; pending UMDPC/PDPO) | `care_appointments_enabled: true` |
| Onboarding, Affiliations, RBAC Verification & Audit Trail | Phase 1 | 6.5 / 10 | **9.5 / 10** (2026-12-29) | 5.0 / 10 (Live D1; pending UMDPC) | `care_appointments_enabled: true` |
| Patient Booking, Reschedule, Cancel & Dependants | Phase 1 | 6.0 / 10 | **9.5 / 10** (2026-12-29) | 5.0 / 10 (Live D1; pending UMDPC/PDPO) | `care_appointments_enabled: true` |
| Smart Scheduling (`Africa/Kampala`), Leave Alerts, Walk-Ins & Queues | Phase 1 | 6.0 / 10 | **9.5 / 10** (2026-12-29) | 5.0 / 10 (Live D1; pending Pilot) | `care_appointments_enabled: true` |
| Fixed Software Subscriptions, Admin Plan Editor, Invoices & Incidents | Phase 1 | 6.5 / 10 | **9.5 / 10** (2026-12-29) | 4.0 / 10 (Pending Ethics/Tariff Review) | `care_appointments_enabled: true` |
| Waiting-Room TV Queue Display (Zero-PII Token Mode) | Wave 1A | N/A | **9.5 / 10** (2026-12-29) | 5.0 / 10 (Live D1 `0364`) | `care_appointments_enabled: true` |
| Smart Waitlist Recovery, Go-to-Clinic Ride & Multi-Language Emergency | Wave 1A/1B | N/A | **9.5 / 10** (2026-12-29) | 5.0 / 10 (Live D1 `0364`) | `care_appointments_enabled: true` |
| Verified Diagnostics, Lab, Imaging, Dental & Optical Directory | Wave 1B | N/A | **9.5 / 10** (2026-12-29) | 5.0 / 10 (Live D1 `0364`) | `care_appointments_enabled: true` |
| Uganda UNEPI Immunization Reminders & Family Care Wallets | Wave 1B/1C | N/A | **9.5 / 10** (2026-12-29) | 4.0 / 10 (Live D1 `0364`; wallet compliance review) | `care_appointments_enabled: true` |
| Anonymized Facility Operational Analytics & Practice Mode Seeder | Wave 1/2 | N/A | **9.5 / 10** (2026-12-29) | 6.0 / 10 (Zero-PII operational telemetry) | `care_appointments_enabled: true` |
| Feature-Phone USSD & Discreet SMS Workflows | Phase 1/2 | 5.0 / 10 | **9.5 / 10** (2026-12-29) | 2.0 / 10 (Pending Uganda Telecom Shortcode) | `care_appointments_enabled: true` |
| Clinical Intake, Consent, Records, Attachments & Referrals | Phase 2 | 5.5 / 10 | **9.5 / 10** (2026-12-29) | **0.0 / 10 (Gated OFF)** | `care_clinical_intake_enabled: false` |
| Doctor-Assisted Remote Consultations | Phase 2 | 5.5 / 10 | **9.5 / 10** (2026-12-29) | **0.0 / 10 (Gated OFF)** | `care_remote_consultations_enabled: false` |
| Digital Prescriptions, Amendments & Chronic Refill Plans | Phase 2/3 | 6.0 / 10 | **9.5 / 10** (2026-12-29) | **0.0 / 10 (Gated OFF)** | `care_prescriptions_enabled: false` |
| NDA-Verified Pharmacy Fulfillment (Duplicate Prevention) | Phase 2 | 6.0 / 10 | **9.5 / 10** (2026-12-29) | **0.0 / 10 (Gated OFF)** | `care_pharmacy_fulfillment_enabled: false` |
| Insurance & Employer Coverage, Copay & Claims Adjudication | Phase 2 | 5.5 / 10 | **9.5 / 10** (2026-12-29) | **0.0 / 10 (Gated OFF)** | `care_insurance_enabled: false` |
| Longitudinal Patient Health Vault & Time-Limited Share Passes | Wave 2 | N/A | **9.5 / 10** (2026-12-29) | **0.0 / 10 (Gated OFF)** | `care_health_vault_enabled: false` |
| Home-Based Care & Licensed Nursing Visits (UNMC/AHPC) | Wave 3 | N/A | **9.5 / 10** (2026-12-29) | **0.0 / 10 (Gated OFF)** | `care_home_nursing_enabled: false` |

---

## 2. Verified Test, Migration & Production Evidence (2026-12-29)

- **Live D1 Migrations Applied on `peebee-api` (`4c80fcd2-0c4e-4594-a598-2b93ae36040d`):**
  - `0362_peebee_care.sql` (26 queries, `44.03ms`)
  - `0363_peebee_care_completion.sql` (11 queries, `7.82ms`)
  - `0364_peebee_care_wave1.sql` (14 queries, `9.13ms`)
  - `0365_peebee_care_wave2_wave3.sql` (10 queries, `9.05ms`)
- **Live Production Smoke Test (`https://api.peebee.online/v1/care/*`):**
  - `GET /v1/care/directory/practitioners` → `HTTP 200` (`{"practitioners":[]}`)
  - `GET /v1/care/directory/services` → `HTTP 200` (`{"services":[]}`)
  - `POST /v1/care/clinical/encounters` → `HTTP 401` (auth required, Phase 2 flags OFF)
- **Automated Integration Suites:**
  - `apps/api/src/care/care.integration.test.ts` — **PASS**
  - `apps/api/src/care/care-wave1.integration.test.ts` — **PASS**
  - `apps/api/src/care/care-wave2.integration.test.ts` — **PASS**
  - `apps/api/src/practice/seed-care.integration.test.ts` — **PASS**
- **Merged PR Trail:** PR #1093 → PR #1101 → PR #1103 → PR #1104 → PR #1106 → PR #1107.

---

## 3. Remaining External Approvals Register

1. **UMDPC:** Written classification of appointment-only software, consulting-room listings, and digital-health licensing.
2. **MoH:** Alignment with Ministry of Health digital-health standards.
3. **PDPO:** Registration under Uganda's Data Protection and Privacy Act & clinical/vault data-handling approval.
4. **NDA:** Pharmacy dispensing scope verification before enabling `care_pharmacy_fulfillment_enabled`.
5. **IRA:** Insurer integration & claims agreements before enabling `care_insurance_enabled`.
6. **UNMC / AHPC:** Home-based nursing & allied health supervision approval before enabling `care_home_nursing_enabled`.
7. **Telecom / SMS Gateway:** Production Uganda USSD shortcode & discreet SMS carrier credentials.
