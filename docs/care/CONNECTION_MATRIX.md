# Peebee Care — Full-Stack Connection Matrix

**Audit Date:** 2026-12-28  
**Branch:** `codex/peebee-care-completion`  
**Scope:** Every Customer, Partner, and Admin Care screen, `/v1/care/*` API route, D1 table, shared service dependency, and test coverage status.

---

## 1. Phase 1 — Doctors, Facilities, Appointments & Queues

| Feature | Role | Screen | API Endpoint(s) | DB Table(s) | Shared Services | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Verified Practitioner & Facility Directory | Patient | `apps/customer/app/care/page.tsx` | `GET /v1/care/directory/practitioners`, `GET /v1/care/directory/facilities` | `care_practitioners`, `care_facilities`, `care_affiliations` | `createApiClient` (`packages/shared/src/care-client.ts`), `ServiceLanding`, `HomeSearch` | Connected & Tested |
| Practitioner Profile & Availability Slots (`Africa/Kampala`) | Patient | `apps/customer/app/care/page.tsx` | `GET /v1/care/directory/practitioners/:id/slots` | `care_schedules`, `care_schedule_exceptions`, `care_appointments` | `createApiClient` | Connected & Tested |
| Dependant Registration & Selection | Patient | `apps/customer/app/care/page.tsx` | `GET /v1/care/dependants`, `POST /v1/care/dependants` | `care_dependants` | `requireAuth`, `createApiClient` | Connected & Tested |
| Appointment Booking, Reschedule, Cancel | Patient | `apps/customer/app/care/page.tsx` | `GET/POST /v1/care/appointments`, `POST /v1/care/appointments/:id/reschedule`, `POST /v1/care/appointments/:id/cancel` | `care_appointments`, `care_notifications` | `requireAuth`, `createApiClient`, `care_feature_flags` | Connected & Tested |
| Queue Check-In & Discreet Notifications | Patient | `apps/customer/app/care/page.tsx` | `POST /v1/care/appointments/:id/check-in`, `GET /v1/care/notifications` | `care_queue_entries`, `care_appointments`, `care_notifications` | `requireAuth`, `createApiClient` | Connected & Tested |
| Facility, Practitioner & Affiliation Onboarding | Partner / Doctor | `apps/partner/app/care/page.tsx` | `GET /v1/care/partner/workspace`, `POST /v1/care/partner/facilities`, `POST /v1/care/partner/practitioners`, `POST /v1/care/partner/affiliations` | `care_facilities`, `care_facility_staff`, `care_practitioners`, `care_affiliations` | `requireAuth`, `createApiClient`, `BottomNav` | Connected & Tested |
| Multi-Location Schedules & Leave/Absence | Partner / Doctor | `apps/partner/app/care/page.tsx` | `POST /v1/care/partner/schedules`, `POST /v1/care/partner/exceptions` | `care_schedules`, `care_schedule_exceptions`, `care_notifications` | `requireAuth`, `createApiClient` | Connected & Tested |
| Appointment Desk (Confirm, Decline, Delay, Walk-In) | Partner / Receptionist | `apps/partner/app/care/page.tsx` | `GET /v1/care/partner/appointments`, `POST /v1/care/partner/appointments/:id/confirm`, `POST /v1/care/partner/appointments/:id/decline`, `POST /v1/care/partner/appointments/:id/delay`, `POST /v1/care/partner/walk-ins` | `care_appointments`, `care_queue_entries`, `care_notifications` | `hasFacilityAccess`, `hasAppointmentPartnerAccess`, `createApiClient` | Connected & Tested |
| Live Queue Desk (Call, Attend, Complete, No-Show, Urgent Triage) | Partner / Receptionist | `apps/partner/app/care/page.tsx` | `GET /v1/care/partner/queue/:facilityId`, `POST /v1/care/partner/queue/:entryId/status` | `care_queue_entries`, `care_appointments`, `care_notifications` | `hasFacilityAccess`, `createApiClient` | Connected & Tested |
| Fixed Software Subscriptions & Invoices | Partner | `apps/partner/app/care/page.tsx` | `GET /v1/care/partner/subscriptions/plans`, `GET /v1/care/partner/subscriptions/invoices`, `POST /v1/care/partner/subscriptions/subscribe` | `care_subscription_plans`, `care_subscription_invoices`, `care_facilities`, `care_practitioners` | `createApiClient` (kept separate from facility consultation fees) | Connected & Tested |
| Admin Verification Queue, Expiry, Suspension & History | Admin | `apps/admin/app/care/page.tsx` | `GET /v1/care/admin/verifications/pending`, `GET /v1/care/admin/entities`, `POST /v1/care/admin/verifications/:entityType/:id`, `GET /v1/care/admin/verifications/history` | `care_facilities`, `care_practitioners`, `care_affiliations`, `care_verification_history` | `requirePermission("care.view" / "care.manage")`, `logActivity` | Connected & Tested |
| Admin Feature Flags, Policies, Plans & Complaints | Admin | `apps/admin/app/care/page.tsx` | `GET/PUT /v1/care/admin/feature-flags`, `GET/PUT /v1/care/admin/policies`, `PUT /v1/care/admin/plans/:code`, `GET/POST /v1/care/admin/incidents`, `GET /v1/care/admin/dashboard` | `settings`, `care_subscription_plans`, `care_incidents`, `care_appointments` | `requirePermission("settings.manage")`, `logActivity` | Connected & Tested |

---

## 2. Phase 2 — Clinical, Prescriptions, Pharmacy, Insurance & USSD (Server-Gated OFF in Production)

| Feature | Role | Gate Flag (Default OFF) | API Endpoint(s) | DB Table(s) | Safeguards |
| --- | --- | --- | --- | --- | --- |
| Consent Management | Patient | Always available (pre-requisite) | `GET/POST /v1/care/clinical/consents`, `POST /v1/care/clinical/consents/:id/revoke` | `care_clinical_consents` | Patient-owned; revocable anytime |
| Clinical Intake, Records, Attachments & Referrals | Patient / Clinician | `care_clinical_intake_enabled: false` | `GET/POST /v1/care/clinical/encounters`, `POST /v1/care/clinical/encounters/:id/notes`, `POST /v1/care/clinical/encounters/:id/attachments`, `POST /v1/care/clinical/referrals` | `care_clinical_encounters`, `care_clinical_access_logs`, `care_clinical_attachments`, `care_referrals` | Active consent + care relationship required; every view/create/amend logged; no clinical data in admin logs |
| Doctor-Assisted Remote Consultations | Patient / Clinician | `care_remote_consultations_enabled: false` | `POST /v1/care/clinical/encounters` (`remote_*`), `POST /v1/care/clinical/encounters/:id/accept` | `care_clinical_encounters`, `care_clinical_access_logs` | No autonomous diagnosis; licensed clinician acceptance required |
| Digital Prescriptions & Amendments | Clinician / Patient | `care_prescriptions_enabled: false` | `GET/POST /v1/care/clinical/prescriptions`, `POST /v1/care/clinical/prescriptions/:id/amend`, `POST /v1/care/clinical/prescriptions/:id/cancel` | `care_prescriptions`, `care_prescription_amendments` | Verified clinician only; immutable amendment log; discreet SMS code never exposes medicine |
| NDA-Verified Pharmacy Fulfillment | Pharmacist | `care_pharmacy_fulfillment_enabled: false` | `POST /v1/care/pharmacy/verify-rx`, `POST /v1/care/pharmacy/fulfillments` | `care_pharmacy_fulfillments`, `care_prescriptions` | Duplicate fulfillment prevention; NDA license required; partial fulfillment & prescriber flagging |
| Insurance & Employer Coverage / Claims | Insurer / Facility / Patient | `care_insurance_enabled: false` | `POST /v1/care/insurance/eligibility`, `POST /v1/care/insurance/claims`, `POST /v1/care/insurance/claims/:id/adjudicate` | `care_insurers`, `care_insurance_policies`, `care_insurance_claims` | Copay breakdown shown before charge; employer never receives diagnoses or clinical notes |
| Feature-Phone USSD & Discreet SMS | Patient | `care_appointments_enabled` / Phase 2 flags | `POST /v1/care/ussd/session` | `care_ussd_sessions`, `care_notifications` | Phone hashed; no diagnoses or drug names in SMS |
