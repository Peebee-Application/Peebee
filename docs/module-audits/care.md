# Peebee Care — Module Audit & Release Readiness Register

**Module:** Peebee Care (Healthcare Access — Uganda)  
**Audit Date:** 2026-12-28  
**Branch:** `codex/peebee-care`  
**Blueprint:** [PEEBEE_CARE_BLUEPRINT.md](../PEEBEE_CARE_BLUEPRINT.md)

---

## 1. Feature Maturity & Production Readiness Matrix

| Feature | Phase | Current Code Rating | Previous Code Rating | Production Readiness | Server Gate Default |
| --- | --- | --- | --- | --- | --- |
| Practitioner & Facility Directory | Phase 1 | 9.5 / 10 (2026-12-28) | N/A | 2.0 / 10 (Pending UMDPC/PDPO) | `care_appointments_enabled: true` |
| Facility & Practitioner Onboarding + Verification | Phase 1 | 9.5 / 10 (2026-12-28) | N/A | 2.0 / 10 (Pending UMDPC) | `care_appointments_enabled: true` |
| Patient Booking, Reschedule, Cancel & Dependants | Phase 1 | 9.5 / 10 (2026-12-28) | N/A | 2.0 / 10 (Pending UMDPC/PDPO) | `care_appointments_enabled: true` |
| Smart Scheduling (`Africa/Kampala`) & Digital Queues | Phase 1 | 9.5 / 10 (2026-12-28) | N/A | 2.0 / 10 (Pending Pilot) | `care_appointments_enabled: true` |
| Fixed Software Subscriptions & Invoicing | Phase 1 | 9.5 / 10 (2026-12-28) | N/A | 2.0 / 10 (Pending Ethics/Tariff Review) | `care_appointments_enabled: true` |
| Clinical Intake & Consent-Based Records | Phase 2 | 9.5 / 10 (2026-12-28) | N/A | 0.0 / 10 (Gated OFF) | `care_clinical_intake_enabled: false` |
| Doctor-Assisted Remote Consultations | Phase 2 | 9.5 / 10 (2026-12-28) | N/A | 0.0 / 10 (Gated OFF) | `care_remote_consultations_enabled: false` |
| Digital Prescriptions & Discreet SMS | Phase 2 | 9.5 / 10 (2026-12-28) | N/A | 0.0 / 10 (Gated OFF) | `care_prescriptions_enabled: false` |
| NDA-Verified Pharmacy Fulfillment | Phase 2 | 9.5 / 10 (2026-12-28) | N/A | 0.0 / 10 (Gated OFF) | `care_pharmacy_fulfillment_enabled: false` |
| Insurance & Employer Coverage/Claims | Phase 2 | 9.5 / 10 (2026-12-28) | N/A | 0.0 / 10 (Gated OFF) | `care_insurance_enabled: false` |

---

## 2. Verification & Test Evidence

- **Integration Test Suite:** `apps/api/src/care/care.integration.test.ts` (in-memory LibSQL D1 simulation with full migrations `0001`–`0362`).
  - Verifies pending-by-default onboarding, Admin verification + history, directory exclusion of unverified/expired entities, double-booking `409` protection, facility confirmation, anonymized queue ticket (`A01`), and `403` server-side blocking of Phase 2 clinical & prescription endpoints.

---

## 3. Register of Remaining External Approvals (Required Before Production Launch)

1. **UMDPC:** Written classification of appointment-only software, consulting-room listings, and digital-health licensing.
2. **MoH:** Alignment with Ministry of Health digital-health standards.
3. **PDPO:** Data Protection & Privacy Office registration and clinical data-handling sign-off.
4. **NDA:** National Drug Authority verification workflow for Phase 2 pharmacy fulfillment.
5. **IRA:** Insurance Regulatory Authority & insurer agreements for Phase 2 claims.
6. **D1 Migration:** Hand-apply `apps/api/src/db/migrations/0362_peebee_care.sql` to live D1 before enabling Care routes in production.
