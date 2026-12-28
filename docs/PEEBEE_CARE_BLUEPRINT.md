# Peebee Care — Architecture & Implementation Blueprint

**Version:** 1.0  
**Target Market:** Uganda (`Africa/Kampala`, UGX)  
**Phased Rollout:**
- **Phase 1 (Launch Target):** Verified Practitioner & Facility Directory, Onboarding, Appointment Booking, Smart Scheduling, Digital Queues, Discreet Notifications, Fixed Software Subscriptions, Admin Controls.
- **Phase 2 (Built & Testable in Sandbox; Production OFF):** Clinical Intake & Records, Doctor-Assisted Remote Consultations, Digital Prescriptions & Referrals, NDA-Verified Pharmacy Fulfillment, Insurance & Employer Coverage/Claims.

---

## 1. Inventory of Reusable Peebee Systems

| Existing System | Location | How Peebee Care Reuses It |
| --- | --- | --- |
| Auth & JWT | `apps/api/src/auth/` (`requireAuth`, `requireRole`) | Patient, practitioner, facility staff, pharmacist, insurer, and admin authentication |
| Admin Permissions & Activity | `apps/api/src/admin/permissions.ts`, `activity.ts` | Least-privilege admin verification, settings audit trail (no clinical data in activity logs!) |
| Settings & Feature Flags | `apps/api/src/lib/settings.ts`, `apps/api/src/settings/routes.ts` | Server-enforced Phase 1 & Phase 2 feature gates, subscription plans, booking/queue policies |
| Pharmacy Module | `apps/api/src/pharmacy/routes.ts`, `apps/customer/app/pharmacy/` | NDA-verified pharmacy store integration for Phase 2 prescription fulfillment |
| Wallet & MoMo | `apps/api/src/wallet/`, `apps/api/src/momo/` | Subscription billing & future clinical co-pay settlement (kept separate from facility consultation fees) |
| Schema Guard | `apps/api/src/lib/schema.ts` (`hasTable`, `hasColumn`) | Safe fallback before hand-applied D1 migrations land in production |
| UI & Design System | `BRAND.md`, `FRONTEND.md`, `packages/shared/filter-bar.css` | Cream/ink/gold/surface tokens, `.page-title`, `.field-box`, `.filter-bar` |
| Audit Control Centre | `docs/module-audits/` | Dedicated `docs/module-audits/care.md` register with Code & Production ratings |

---

## 2. Role & Permission Matrix

| Role | Directory & Booking | Facility/Queue Mgmt | Admin Verification & Flags | Clinical Records & Rx | Pharmacy Fulfillment | Insurance Claims |
| --- | --- | --- | --- | --- | --- | --- |
| **Patient / Customer** | Browse, book, reschedule, cancel, check-in, manage dependants | View own queue ticket & wait estimate | No | View own records, grant/revoke consent | View own Rx status | View own coverage & copay |
| **Practitioner (Doctor)** | Manage own profile, view own bookings | View/update own schedule & queue | No | Create/sign encounters & Rx (with consent) | Flag review | No |
| **Facility Admin / Receptionist** | No | Manage facility, invite staff/doctors, confirm/reschedule/walk-in/triage | No | No (receptionist never sees clinical notes) | No | Submit facility claims |
| **Pharmacist** | No | No | No | View authorized Rx only (no full chart) | Verify NDA & fulfill/partial/flag Rx | No |
| **Insurer / Employer** | No | No | No | **NEVER** sees diagnoses or clinical notes | No | Manage policies, preauth, claims |
| **Peebee Admin** | View directory | Suspend/verify | Verify licenses, configure plans & feature flags, view metadata-only audit | **NEVER** sees clinical notes in normal logs | Verify NDA license | Verify IRA license |

---

## 3. Feature Flags (Server-Enforced, Clinical Default OFF)

Stored in `settings` under `care_feature_flags` and enforced on every API route:
- `care_appointments_enabled`: `true` (Phase 1)
- `care_clinical_intake_enabled`: `false` (Phase 2 — OFF in production)
- `care_remote_consultations_enabled`: `false` (Phase 2 — OFF in production)
- `care_prescriptions_enabled`: `false` (Phase 2 — OFF in production)
- `care_pharmacy_fulfillment_enabled`: `false` (Phase 2 — OFF in production)
- `care_insurance_enabled`: `false` (Phase 2 — OFF in production)
- `care_clinical_payments_enabled`: `false` (Phase 2 — OFF in production)
- `care_sandbox_mode_enabled`: `false` (Controlled synthetic-data testing)

---

## 4. Screen Map

- **Peebee Customer (`apps/customer/app/care/`):**
  - `/care` — Doctor & facility directory (specialty, location, availability, fee, facility type), quick links to My Appointments & Dependants.
  - `/care/appointments` — Patient booking history, upcoming confirmed/requested visits, reschedule/cancel, check-in, live queue ticket & wait estimate, dependant booking.
- **Peebee Partners (`apps/partner/app/care/`):**
  - `/care` — Facility & Practitioner onboarding, affiliation management, receptionist queue desk (confirm requests, walk-ins, call next, urgent triage, delay/absence notices), subscription status.
- **Peebee Admin (`apps/admin/app/care/`):**
  - `/care` — Verification queue (facilities, practitioners, pharmacies), expiry tracking, feature flag controls (Phase 2 OFF by default), subscription plan configuration, performance & compliance dashboard.

---

## 5. Regulatory & Approval Gates (Uganda)

1. **UMDPC (Uganda Medical and Dental Practitioners Council):** Written classification of appointment software, consulting-room listings, and digital-health licensing.
2. **Ministry of Health (MoH):** Digital-health standards compliance.
3. **National Drug Authority (NDA):** Pharmacy eligibility and dispensing scope verification.
4. **Personal Data Protection Office (PDPO):** Registration under Uganda's Data Protection and Privacy Act.
5. **Insurance Regulatory Authority (IRA):** Licensed insurer integrations and claims agreements.
