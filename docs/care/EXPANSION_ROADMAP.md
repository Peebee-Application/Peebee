# Peebee Care — Detailed Product Expansion & Ecosystem Blueprint (Uganda)

**Document Version:** 2.0  
**Date:** 2026-12-28  
**Market:** Uganda (`Africa/Kampala`, UGX, low-bandwidth mobile + USSD/SMS)  
**Baseline:** Builds on Peebee Care Phase 1 & server-gated Phase 2 (`0362_peebee_care.sql`, `0363_peebee_care_completion.sql`, `/v1/care/*`).

---

## Executive Summary

Peebee Care Phase 1 solves Uganda's core healthcare-access bottleneck: eliminating wasted travel, unconfirmed doctor availability, opaque pricing, and chaotic waiting rooms.

Because Peebee Care lives inside the **Peebee Super App**—alongside Rides/Boda, Ambulance, Pharmacy, Wallet/MoMo, Clarion Savings Circles, and Peebee Hire—it can expand into an unmatched, trusted healthcare logistics and continuity layer without duplicating platform infrastructure or violating medical regulations.

This blueprint details **13 expansion initiatives** across three tiers:
1. **Wave 1 (Phase 1 Non-Clinical Expansions):** Zero clinical licensing blockers; immediate clinic adoption, retention, and patient trust.
2. **Wave 2 (Peebee Super-App Ecosystem Synergies):** Cross-module mobility, emergency transport, diaspora/family care wallets, and community health savings.
3. **Wave 3 (Phase 2 & 3 Regulatory-Gated Clinical & Institutional Expansions):** Built behind server-enforced feature flags (default **OFF** in production) pending formal UMDPC, MoH, NDA, PDPO, IRA, UNMC, and AHPC approvals.

---

## PART 1 — WAVE 1: NON-CLINICAL EXPANSIONS (IMMEDIATE PILOT)

### 1.1 Live Waiting-Room Queue Display (`/care/display/[facilityId]`)

#### Problem in Uganda
Patients waiting at busy clinics and hospitals in Kampala, Wakiso, Entebbe, Jinja, or Mbarara often crowd the reception desk asking *"How many people are ahead of me?"* When a nurse prioritizes an urgent child or pregnant mother, uncommunicated queue jumps cause conflict and distrust.

#### Product Design
- **Dedicated Display Route:** `apps/partner/app/care/display/[facilityId]/page.tsx` — fullscreen, high-contrast, dark/light legible layout designed for low-cost Android tablets, reception monitors, or Smart TVs.
- **Zero-Login Pairing:** Facility admins generate a revocable, read-only **Display Pairing Token** (`care_display_tokens`) with an optional room filter (e.g., `All Rooms`, `Pediatrics`, `Triage`).
- **Strict Privacy Architecture:**
  - Displays **only** anonymized ticket numbers (`A01`, `W04`), status (`NOW SERVING`, `NEXT UP`, `WAITING`), room/desk label (`Room 2`), and optional clinic-wide delay banner (`General Clinic: +15 min`).
  - **Never** displays patient names, phone numbers, booking references, specialties that reveal sensitive conditions (e.g., HIV/mental health clinics), or clinical reasons.
- **Audio & Low-Bandwidth Chime:** Optional gentle chime + text-to-speech announcement (*"Ticket A zero one, please proceed to Room two"*), polling every 10–15 seconds with graceful offline staleness banner.

#### Technical Specification
- **DB Table (`care_display_tokens`):** `id`, `facility_id`, `token_hash`, `room_label`, `is_active`, `created_by_user_id`, `expires_at`, `created_at`.
- **API Endpoint:** `GET /v1/care/display/:facilityId?token=...` (returns anonymized queue snapshot, `Cache-Control: no-store`).
- **Monetization:** Included in Clinic (`UGX 75k–100k/mo`) and Hospital (`UGX 200k–350k/mo`) SaaS tiers; strong upsell driver from Free Verified Listing.

---

### 1.2 Multi-Language & Low-Literacy Accessibility

#### Problem in Uganda
While urban professionals navigate in English, millions of patients, parents, and elderly dependants communicate primarily in **Luganda, Runyankole/Rukiga, Lusoga, Luo (Acholi/Lango), Ateso, or Swahili**.

#### Product Design
- **Supported Languages (Phase 1B):** English (`en`), Luganda (`lg`), Runyankole (`nyn`), Lusoga (`xog`), Swahili (`sw`), with extensible locale dictionaries.
- **Localized Surfaces:**
  1. Customer `/care` booking flow, status badges (`Requested`, `Confirmed`, `Delayed`, `Checked In`), and arrival instructions.
  2. Discreet SMS templates (booking confirmation, delay alert, cancellation recovery, reminder).
  3. Feature-phone USSD menu (`*...#` language selection on step 1).
- **Audio Read-Aloud Assist:** Reuse Peebee's existing Luganda/speech infrastructure (`apps/api/src/speech/`) to offer optional audio playback of arrival instructions and queue updates for low-literacy or visually impaired patients.
- **Safety Rule:** Every emergency guidance translation must be reviewed and signed off by a licensed Ugandan medical practitioner to ensure zero misinterpretation of red-flag symptoms.

#### Technical Specification
- **User Preference:** Store `preferred_language` on user profile / dependant record.
- **Admin Config:** Translation overrides & active locales managed in Admin Settings (`care_locales`).

---

### 1.3 Verified Diagnostics, Laboratory, Imaging, Dental & Optical Directory

#### Problem in Uganda
Patients frequently travel across town for a complete blood count (CBC), malaria RDT, obstetric ultrasound, X-ray, dental scaling, or eye exam—only to find the ultrasound machine is under maintenance, lab reagents are out of stock, or they needed to fast for 8 hours.

#### Product Design
- **Expanded Facility Types:** Extend `care_facilities.facility_type` to support `diagnostic_lab`, `imaging_center`, `dental_clinic`, and `optical_clinic` alongside `hospital`, `clinic`, and `consulting_room`.
- **Service & Price Catalogue (`care_facility_services`):**
  - Service name (e.g., *Abdominal Ultrasound*, *Lipid Profile*, *Dental Cleaning*, *Comprehensive Eye Exam*).
  - Category (`laboratory`, `imaging`, `dental`, `optical`, `vaccination`).
  - Transparent UGX price (clearly marked whether fixed or facility estimate).
  - Live operational status (`available`, `reagents_out`, `equipment_maintenance`) toggled by facility staff.
  - Non-clinical preparation instructions (e.g., *"Fast for 8–10 hours; water permitted"*, *"Bring prior prescription glasses"*).
  - Expected turnaround time for results (e.g., *2 hours*, *Next day*).

#### Technical Specification
- **DB Table (`care_facility_services`):** `id`, `facility_id`, `category`, `service_name`, `price_ugx`, `is_estimate`, `prep_instructions`, `turnaround_text`, `availability_status`, `updated_at`.
- **API Endpoints:**
  - `GET /v1/care/directory/services?category=&district=&max_price_ugx=`
  - `POST /v1/care/partner/facilities/:id/services`
  - `PATCH /v1/care/partner/services/:id/availability`
- **Regulatory Note:** Purely logistical discovery, pricing transparency, and slot booking—no interpretation of diagnostic results in Phase 1.

---

### 1.4 Automated No-Show Prevention & Smart Waitlist Recovery

#### Problem in Uganda
Clinics suffer 20–35% no-show rates on advance bookings, leaving doctors idle while other patients were turned away because slots looked full.

#### Product Design
- **Two-Stage Discreet Reminders:**
  - **T–24 hours:** *"Peebee Care Ref PB-CARE-7F9A: Confirmed visit tomorrow at 10:00. Reply 1 to confirm or 2 to free your slot."*
  - **T–2 hours:** *"Peebee Care Ref PB-CARE-7F9A: Your visit is in 2 hours. Current clinic status: On time."*
- **Smart Waitlist (`care_waitlist`):**
  - If a doctor's day is fully booked, patients can tap **"Join Waitlist for Earlier Slot"**.
  - When another patient cancels (or replies `2`), the system automatically notifies the top 3 waitlisted patients in FIFO order; first to confirm claims the slot atomically (preventing race conditions).
- **Admin-Controlled Policy:** Reminder cadence, waitlist claim window (e.g., 15 minutes), and SMS cap enforcement configured in `settings` (`care_booking_policies`).

#### Technical Specification
- **DB Table (`care_waitlist`):** `id`, `patient_user_id`, `dependant_id`, `practitioner_id`, `facility_id`, `affiliation_id`, `preferred_date`, `status` (`waiting`, `offered`, `claimed`, `expired`), `offered_at`, `expires_at`, `created_at`.
- **Cron Integration:** Runs inside existing Cloudflare Worker scheduled trigger (`apps/api/src/worker.ts` `*/2 * * * *`).

---

### 1.5 Opt-In Preventive, Antenatal & Immunization Schedule Reminders

#### Problem in Uganda
Missed childhood vaccination milestones (BCG, Polio, DPT-HepB-Hib, PCV, Measles-Rubella) and antenatal care (ANC) visits are major drivers of preventable morbidity.

#### Product Design
- **Guardian Opt-In:** When adding a child dependant (`care_dependants`) with a date of birth, or opting into an ANC schedule, the guardian can enable logistical reminders aligned to Uganda's **UNEPI (Uganda National Expanded Programme on Immunization)** standard calendar (At Birth, 6 wks, 10 wks, 14 wks, 9 mos, 18 mos).
- **One-Tap Booking:** Each reminder links directly to verified nearby clinics offering immunization/ANC slots.
- **Strict Non-Clinical Boundary:** Displays only standard public-health milestone dates and booking links—never diagnoses, vaccine contraindication advice, or clinical triage.

---

## PART 2 — WAVE 2: PEEBEE SUPER-APP ECOSYSTEM SYNERGIES

### 2.1 One-Tap "Go to Clinic" (Peebee Car & Boda Integration)

#### Concept
Bridge the physical gap between booking a doctor and arriving at the clinic safely and on time.

#### User Journey
1. Patient has a `confirmed` appointment at **Kololo Care Clinic** for `14:00`.
2. Appointment card shows a **"Book Ride to Clinic"** action button (linked to `/ride/car` or `/ride/boda` with query params `?destLat=...&destLng=...&destLabel=Kololo+Care+Clinic`).
3. **Delay-Aware Departure Suggestion:** If the clinic posts a `+30 min` delay via `POST /v1/care/partner/appointments/:id/delay`, the Customer card updates: *"Clinic running ~30m late. Suggested departure: 14:05 instead of 13:35."*
4. **Strict Driver Privacy:** The Peebee Car/Boda driver receives **only** the pickup pin and facility street address—never that it is a medical appointment, never the booking reference, and never any patient health information.

#### Integration Touchpoints
- `apps/customer/app/care/page.tsx` → deep-link into existing `apps/customer/app/ride/` checkout flow using verified `care_facilities.latitude`, `longitude`, and `name`.

---

### 2.2 Direct Emergency Escalation (Peebee Ambulance Integration)

#### Concept
Ensure patients experiencing red-flag symptoms never get stuck in a routine appointment booking screen.

#### User Journey
1. Prominent, accessible **"Need Urgent / Emergency Help?"** banner on `/care` and USSD option `3`.
2. Displays professionally approved Uganda emergency guidance (chest pain, severe bleeding, difficulty breathing, seizures, sudden collapse, obstetric emergencies).
3. One-tap routing to:
   - **Peebee Ambulance** (`/ride/ambulance` — existing module) when active in the patient's area.
   - **Uganda Emergency Services** (`911` / `999`) tel link.
   - Nearest verified `hospital` with 24/7 emergency department flag (`has_emergency_dept = 1`).
4. **Partner Reception Escalation:** Receptionists who mark a walk-in as `emergency_triage` needing hospital transfer can trigger an ambulance request directly from the Partner Queue Desk.

---

### 2.3 Family & Diaspora Care Wallets (Peebee Wallet & MoMo)

#### Problem in Uganda
Ugandans working in Kampala or in the diaspora (UK, US, UAE, Europe) frequently send Mobile Money to pay for elderly parents' or children's clinic visits. Funds are often diverted, or sponsors have no confirmation that the relative saw a verified doctor.

#### Product Design
- **Dedicated Care Allowance (`care_family_wallets`):**
  - Sponsor links a verified Peebee Wallet (`apps/api/src/wallet/`) and allocates a UGX Care Allowance for named dependants/beneficiaries.
  - Beneficiaries book verified Care facilities/doctors and settle consultation fees directly from the Care Allowance via Peebee's existing ledger (`apps/api/src/ledger/`).
  - **Financial-Only Receipts:** Sponsor receives an instant receipt showing: *Date, Verified Facility Name, Amount Paid (UGX), Receipt Ref*.
  - **Hard Privacy Wall:** Sponsor **never** sees diagnoses, clinical notes, prescriptions, or doctor specialty if marked private by the adult beneficiary.
- **Ethics & Compliance:** Peebee charges **zero percentage cut** on consultation fees—only standard published payment-rail/wallet transfer fees, keeping facility consultation charges strictly separate from Peebee Care SaaS subscriptions.

---

### 2.4 Community Health Savings Circles (Peebee Clarion & Stage Savings)

#### Problem in Uganda
Sudden outpatient bills or maternity expenses frequently force low-income households and boda riders to borrow at predatory rates.

#### Product Design
- **Health Pot Template in Clarion Circles (`apps/api/src/clarion-circles/`):**
  - SACCOs, boda stages, women's groups, and extended families can create a dedicated **Peebee Care Health Circle**.
  - Members make small weekly/monthly contributions via MoMo into the group's governed ledger.
  - When a member or registered dependant books a verified Care facility, group signatories approve a direct disbursement to the facility's verified settlement account—preventing cash leakage while preserving patient medical privacy (signatories approve a financial voucher request, not medical records).

---

## PART 3 — WAVE 3: REGULATORY-GATED CLINICAL & INSTITUTIONAL EXPANSIONS (PHASE 2 & 3 — DEFAULT OFF)

> **Compliance Mandate:** Every Wave 3 capability below is engineered behind server-enforced feature flags (default `false` in production), testable only with synthetic sandbox data until written approvals from **UMDPC, MoH, NDA, PDPO, IRA, UNMC, and AHPC** are recorded in the Audit Control Centre.

### 3.1 Home-Based Care & Licensed Nursing Visits (Peebee Hire + Care)

#### Concept
Connect patients recovering from surgery, new mothers, elderly patients, and mobility-limited individuals with **verified, licensed nurses, midwives, and physiotherapists** for scheduled home visits.

#### Safeguards & Verification
- Separate verification track for **Uganda Nurses and Midwives Council (UNMC)** and **Allied Health Professionals Council (AHPC)** licenses, plus mandatory supervising facility or physician affiliation where required by law.
- Fixed scope of non-emergency home services (wound dressing, blood pressure/glucose monitoring, postnatal checks, physiotherapy sessions, medication adherence support).
- GPS check-in/check-out at patient address, safety SOS button, and mandatory clinical encounter logging (`care_clinical_encounters`).
- Server Gate: `care_home_nursing_enabled: false`.

---

### 3.2 Longitudinal Patient Health Vault & Time-Limited Consent Sharing

#### Problem in Uganda
Patients carry crumpled paper booklets between hospitals; when they visit a specialist, previous lab results, X-rays, and drug allergy histories are lost, forcing costly repeat tests and risking adverse drug reactions.

#### Product Design
- **Encrypted Patient-Owned Vault (`care_clinical_attachments` + R2 private bucket):**
  - Stores lab PDFs, imaging scans, vaccination cards, allergy profiles, and clinician-signed discharge summaries.
  - Encrypted at rest with per-record access control; never cached in public CDN or exposed via unsigned URLs.
- **Time-Limited Consent Pass (`care_share_grants`):**
  - Patient taps **"Share Records with Dr. Mukasa for 2 Hours"** (or scans the clinician's verified QR code at the desk).
  - Generates a short-lived, scope-limited consent token (`allergies + lab_results`, expires automatically after 2 hours, revocable in one tap).
  - Every file view writes an immutable row to `care_clinical_access_logs` visible to the patient (*"Dr. David Mukasa viewed CBC_Lab_Report.pdf at 10:14 EAT"*).
- Server Gate: `care_clinical_intake_enabled: false`.

---

### 3.3 Chronic-Care Medication Refill Subscriptions (NDA-Verified Pharmacies)

#### Problem in Uganda
Patients managing hypertension, diabetes, asthma, or thyroid conditions frequently lapse on medication due to stockouts, travel time, or forgetting refills.

#### Product Design
- **Clinician-Authorized Repeat Prescriptions Only:**
  - During a verified encounter, a licensed clinician may authorize a repeat prescription with explicit refill count (e.g., `3 monthly refills`), interval (`30 days`), and hard expiry date.
  - **No automated prescribing or unauthorized renewals:** Once refills are exhausted, the patient is prompted to book a follow-up clinician review.
- **NDA-Verified Pharmacy Workflow (`apps/api/src/pharmacy/` + `care_pharmacy_fulfillments`):**
  - 5 days before the next refill due date, the patient receives a discreet prompt (*"Your scheduled pharmacy order Ref RX-492K is ready to prepare"*).
  - Licensed pharmacist verifies stock, checks for drug interactions/flags, records exact batch/quantity dispensed, and marks ready for compliant pickup or authorized delivery in discreet, tamper-evident packaging.
- Server Gate: `care_prescriptions_enabled: false` + `care_pharmacy_fulfillment_enabled: false`.

---

### 3.4 Corporate Wellness & Employer Health Administration (IRA-Aligned)

#### Concept
Enable Ugandan SMEs, NGOs, and corporates to manage employee health benefits seamlessly—either via **licensed IRA insurers** or **employer-funded outpatient budgets**.

#### Strict Employer Privacy Wall
- Employers manage: employee/dependant enrollment, coverage tier, monthly budget limits, and financial reconciliation invoices.
- Employers **NEVER** receive: employee diagnoses, ICD-10 codes, prescription lists, clinician notes, or sensitive specialty visits.
- Insurers receive only the minimum claims adjudication evidence authorized by patient consent under IRA and PDPO rules.
- Server Gate: `care_insurance_enabled: false`.

---

### 3.5 Anonymized Facility Analytics & Public-Health Demand Insights

#### Concept
Provide data-driven operational intelligence to paying Clinic and Hospital SaaS subscribers—and eventually anonymized public-health trend reports—without ever compromising patient privacy.

#### Metrics Provided to Subscribing Facilities
- **Operational Reliability:** Confirmation speed (median minutes to confirm), confirmation rate, cancellation reasons, no-show rate by day/hour.
- **Queue Performance:** Average waiting time (check-in → called), consultation duration variance, peak congestion windows.
- **Unmet Demand (Aggregated):** Top searched specialties and districts with zero available slots (e.g., *"High unfulfilled search demand for Pediatrics in Wakiso/Kira on Saturdays"*), helping hospitals schedule visiting specialists profitably.
- **Privacy Guarantee:** Minimum k-anonymity cohort thresholds (e.g., suppress buckets with `< 10` visits); zero PII or clinical attributes in analytics tables.

---

## PART 4 — MONETIZATION & ETHICS GUARDRAILS

| Revenue Stream | Payer | Model | Ethical / Regulatory Boundary |
| --- | --- | --- | --- |
| **Core Care SaaS** | Practitioners, Clinics, Hospitals, Labs | Fixed monthly subscription (`Free`, `UGX 30k–50k`, `75k–100k`, `200k–350k+`) | 0% commission on consultation fees; never sell clinical ranking |
| **SMS & Reminder Packs** | Subscribing Facilities | Included monthly cap + transparent per-SMS overage | Discreet logistical templates only |
| **Waiting-Room Display & Analytics** | Clinics & Hospitals | Bundled in Clinic/Hospital SaaS tiers | Zero patient PII on displays or analytics |
| **Ride-to-Clinic Cross-Sell** | Patients (normal ride fare) | Standard Peebee Car/Boda fare | No healthcare surcharge; driver sees address only |
| **Enterprise / Insurer Connectivity (Phase 2)** | Licensed Insurers / Employers | Fixed platform integration / per-active-member software fee | IRA approval required; Peebee is never the insurer |

---

## PART 5 — PRIORITIZED IMPLEMENTATION ROADMAP & ACCEPTANCE GATES

| Wave | Deliverables | New Migrations / Tables | Regulatory Gate | Success KPI |
| --- | --- | --- | --- | --- |
| **Wave 1A** | Waiting-Room Queue Display, One-Tap Ride-to-Clinic, Waitlist & Auto-Reminders | `care_display_tokens`, `care_waitlist` | Non-clinical (Phase 1) | ≥ 30% reduction in no-shows; ≥ 20% clinic display adoption |
| **Wave 1B** | Multi-Language (Luganda + regional), Diagnostics/Labs/Dental Directory, UNEPI Immunization Reminders | `care_facility_services`, `care_reminder_schedules` | Non-clinical (Phase 1) | ≥ 25% bookings in non-English locales or diagnostics |
| **Wave 1C** | Family & Diaspora Care Wallets, Clarion Health Savings Circles | `care_family_wallets` (linked to `wallet`/`ledger`) | Wallet / Financial compliance | Repeat diaspora-funded bookings with 100% financial receipt clarity |
| **Wave 2** | Longitudinal Patient Vault & Time-Limited Consent Sharing, Remote Consultations, Digital Rx & NDA Pharmacy | `care_share_grants` (extends `0362`/`0363`) | UMDPC + MoH + PDPO + NDA | 100% access-logged clinical views; 0 duplicate Rx dispenses |
| **Wave 3** | Home-Based Nursing, Chronic Refill Subscriptions, Corporate/IRA Claims & Facility Analytics | `care_home_visits`, `care_refill_plans` | UNMC + AHPC + NDA + IRA | Audited insurer reconciliation & zero employer clinical leaks |

---

## PART 6 — NEXT RECOMMENDED ENGINEERING SPRINT (WAVE 1A)

To deliver maximum immediate value for the Uganda pilot without triggering clinical licensing delays, the recommended next engineering sprint is **Wave 1A**:
1. **Waiting-Room Queue Display** (`/care/display/[facilityId]` + `care_display_tokens` + anonymized public endpoint).
2. **One-Tap "Go to Clinic"** button on Customer confirmed appointment cards (delay-aware pickup suggestion linked to Peebee Car/Boda).
3. **Smart Waitlist & Discreet SMS Reminders** (`care_waitlist` + 24h/2h reminder worker job).
