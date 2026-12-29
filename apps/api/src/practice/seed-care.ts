import type { DbStatement } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { runSeed } from "./batch.js";

const NO_PASSWORD = "practice-account-no-password";

function todayKampala(): string {
  return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * Seeds a rich, Uganda-authentic synthetic Peebee Care world inside the
 * Practice database so Customer (`prac_cust_amina`), Partner (`prac_partner_1`),
 * and Admin can demo every Phase 1 + Wave 1 workflow immediately.
 *
 * Safe to run repeatedly (`INSERT OR IGNORE`). Uses strictly `prac_` IDs and
 * fictional data. Never activates Phase 2 clinical flags.
 */
export async function seedCare(): Promise<void> {
  if (!(await hasTable("care_facilities"))) return;

  const today = todayKampala();
  const tomorrow = new Date(Date.now() + 27 * 3600 * 1000).toISOString().slice(0, 10);
  const statements: DbStatement[] = [];

  // 1. Practice practitioner user accounts (fictional, no-password)
  const docUsers = [
    ["prac_care_u_sarah", "Dr. Sarah Okello", "0790009101"],
    ["prac_care_u_david", "Dr. David Mukasa", "0790009102"],
    ["prac_care_u_grace", "Dr. Grace Namukasa", "0790009103"],
    ["prac_care_u_ibrahim", "Dr. Ibrahim Ssemakula", "0790009104"],
    ["prac_care_u_ronald", "Dr. Ronald Tumwine", "0790009105"],
  ] as const;

  for (const [id, name, phone] of docUsers) {
    statements.push({
      sql: `INSERT OR IGNORE INTO users (id, phone, name, password_hash, role, status, phone_verified_at, wallet_balance, wallet_balance_sandbox)
            VALUES (?, ?, ?, ?, 'customer', 'active', datetime('now'), 0, 100000)`,
      args: [id, phone, name, NO_PASSWORD],
    });
  }

  // 2. Practice facilities (owned by prac_partner_1 so Partner Practice Mode sees them immediately)
  const facilities = [
    [
      "prac_care_fac_kololo",
      "prac_partner_1",
      "Kololo Family Clinic",
      "clinic",
      "UMDPC-PRAC-001",
      "2028-12-31",
      "verified",
      "Kampala",
      "Kololo",
      "Plot 18 Acacia Avenue, Kololo",
      0.3292,
      32.5892,
      "Step-free ramp at main entrance; pediatric play area",
      "clinic",
    ],
    [
      "prac_care_fac_nakasero",
      "prac_partner_1",
      "Nakasero Specialist Hospital",
      "hospital",
      "UMDPC-PRAC-002",
      "2028-12-31",
      "verified",
      "Kampala",
      "Nakasero",
      "Plot 7 Lumumba Avenue, Nakasero",
      0.3176,
      32.5786,
      "24/7 emergency bay, elevator access, wheelchair parking",
      "hospital",
    ],
    [
      "prac_care_fac_entebbe",
      "prac_partner_1",
      "Lakeview Consulting Rooms",
      "consulting_room",
      "UMDPC-PRAC-003",
      "2028-12-31",
      "verified",
      "Wakiso",
      "Entebbe Kitoro",
      "Plot 4 Portal Road, Kitoro, Entebbe",
      0.0561,
      32.4689,
      "Ground-floor consulting suites near Kitoro stage",
      "independent",
    ],
    [
      "prac_care_fac_pending",
      "prac_partner_1",
      "Ntinda Community Clinic",
      "clinic",
      "UMDPC-PRAC-PEND1",
      "2028-06-30",
      "pending",
      "Kampala",
      "Ntinda",
      "Ntinda Complex Road",
      0.3476,
      32.6152,
      "Pending Admin verification in Practice Mode",
      "free_listing",
    ],
  ] as const;

  for (const f of facilities) {
    statements.push({
      sql: `INSERT OR IGNORE INTO care_facilities (
              id, owner_user_id, name, facility_type, license_number, licensing_body, license_expires_at,
              verification_status, district, area, address, latitude, longitude, accessibility_notes,
              subscription_plan_code, subscription_status
            ) VALUES (?, ?, ?, ?, ?, 'UMDPC', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      args: [...f],
    });
    statements.push({
      sql: `INSERT OR IGNORE INTO care_facility_staff (id, facility_id, user_id, role, status)
            VALUES (?, ?, 'prac_partner_1', 'facility_admin', 'active')`,
      args: [`prac_care_staff_${f[0]}`, f[0]],
    });
  }

  // 3. Practice practitioners (4 verified + 1 pending for Admin review)
  const practitioners = [
    [
      "prac_care_doc_sarah",
      "prac_care_u_sarah",
      "Dr. Sarah Okello",
      "UMDPC-DOC-PRAC-101",
      "2028-12-31",
      "MBChB (Mak), MMed Pediatrics",
      '["Pediatrics","General Practice","Child Immunization"]',
      '["English","Luganda","Luo"]',
      "independent",
      "Experienced pediatrician focused on child wellness and preventive care.",
      "verified",
    ],
    [
      "prac_care_doc_david",
      "prac_care_u_david",
      "Dr. David Mukasa",
      "UMDPC-DOC-PRAC-102",
      "2028-12-31",
      "MBChB, MMed Internal Medicine",
      '["Internal Medicine","Cardiology","Hypertension"]',
      '["English","Luganda","Runyankole"]',
      "hospital_doctor",
      "Consultant physician managing adult chronic and cardiac conditions.",
      "verified",
    ],
    [
      "prac_care_doc_grace",
      "prac_care_u_grace",
      "Dr. Grace Namukasa",
      "UMDPC-DOC-PRAC-103",
      "2028-12-31",
      "MBChB, MMed Obstetrics & Gynecology",
      '["Obstetrics & Gynecology","Antenatal Care","Women Health"]',
      '["English","Luganda","Lusoga"]',
      "visiting_doctor",
      "Visiting OB/GYN specialist practicing across Kololo and Nakasero.",
      "verified",
    ],
    [
      "prac_care_doc_ibrahim",
      "prac_care_u_ibrahim",
      "Dr. Ibrahim Ssemakula",
      "UMDPC-DOC-PRAC-104",
      "2028-12-31",
      "BDS (Mak) Dental Surgery",
      '["Dental Surgery","Preventive Dentistry"]',
      '["English","Luganda","Swahili"]',
      "independent",
      "Gentle family and restorative dental care.",
      "verified",
    ],
    [
      "prac_care_doc_pending",
      "prac_care_u_ronald",
      "Dr. Ronald Tumwine",
      "UMDPC-DOC-PEND-105",
      "2028-12-31",
      "MBChB, Dermatology",
      '["Dermatology"]',
      '["English","Runyankole"]',
      "independent",
      "Pending Admin verification in Practice Mode.",
      "pending",
    ],
  ] as const;

  for (const p of practitioners) {
    statements.push({
      sql: `INSERT OR IGNORE INTO care_practitioners (
              id, user_id, full_name, registration_number, licensing_body, license_expires_at,
              qualifications, specialties_json, languages_json, practitioner_type, bio, verification_status
            ) VALUES (?, ?, ?, ?, 'UMDPC', ?, ?, ?, ?, ?, ?, ?)`,
      args: [...p],
    });
  }

  // 4. Affiliations (including multi-facility visiting doctors!)
  const affiliations = [
    ["prac_care_aff_1", "prac_care_doc_sarah", "prac_care_fac_kololo", "independent_room", 50000, 0, "active"],
    ["prac_care_aff_2", "prac_care_doc_sarah", "prac_care_fac_entebbe", "visiting", 45000, 0, "active"],
    ["prac_care_aff_3", "prac_care_doc_david", "prac_care_fac_nakasero", "staff", 80000, 1, "active"],
    ["prac_care_aff_4", "prac_care_doc_grace", "prac_care_fac_nakasero", "visiting", 75000, 1, "active"],
    ["prac_care_aff_5", "prac_care_doc_grace", "prac_care_fac_kololo", "visiting", 70000, 0, "active"],
    ["prac_care_aff_6", "prac_care_doc_ibrahim", "prac_care_fac_kololo", "independent_room", 60000, 0, "active"],
  ] as const;

  for (const a of affiliations) {
    statements.push({
      sql: `INSERT OR IGNORE INTO care_affiliations (
              id, practitioner_id, facility_id, affiliation_type, consultation_fee_ugx, is_facility_estimate, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [...a],
    });
    // 7-day Africa/Kampala schedule (08:30–17:00, break 13:00–14:00) so slots are ALWAYS open any day
    for (let dow = 0; dow <= 6; dow++) {
      statements.push({
        sql: `INSERT OR IGNORE INTO care_schedules (
                id, affiliation_id, practitioner_id, facility_id, day_of_week, start_time, end_time,
                slot_duration_minutes, break_start, break_end, max_patients_per_slot, is_active
              ) VALUES (?, ?, ?, ?, ?, '08:30', '17:00', 30, '13:00', '14:00', 1, 1)`,
        args: [`prac_care_sch_${a[0]}_${dow}`, a[0], a[1], a[2], dow],
      });
    }
  }

  // 5. Practice Customer (`prac_cust_amina`) dependant, appointments, queue ticket, and notification
  statements.push({
    sql: `INSERT OR IGNORE INTO care_dependants (id, guardian_user_id, full_name, relationship, date_of_birth, gender, consent_confirmed)
          VALUES ('prac_care_dep_kato', 'prac_cust_amina', 'Baby Kato Nakato', 'child', '2025-11-15', 'male', 1)`,
    args: [],
  });

  statements.push({
    sql: `INSERT OR IGNORE INTO care_appointments (
            id, booking_ref, patient_user_id, dependant_id, practitioner_id, facility_id, affiliation_id,
            appointment_date, slot_start, slot_end, status, estimated_wait_minutes, delay_minutes,
            arrival_instructions, fee_ugx
          ) VALUES (
            'prac_care_appt_1', 'PB-CARE-DEMO1', 'prac_cust_amina', 'prac_care_dep_kato',
            'prac_care_doc_sarah', 'prac_care_fac_kololo', 'prac_care_aff_1',
            ?, '10:00', '10:30', 'checked_in', 10, 0,
            'Arrive 15 minutes early at Kololo Family Clinic Reception.', 50000
          )`,
    args: [today],
  });

  statements.push({
    sql: `INSERT OR IGNORE INTO care_queue_entries (id, appointment_id, facility_id, practitioner_id, queue_date, ticket_number, status, priority_rank)
          VALUES ('prac_care_q_1', 'prac_care_appt_1', 'prac_care_fac_kololo', 'prac_care_doc_sarah', ?, 'A01', 'waiting', 0)`,
    args: [today],
  });

  statements.push({
    sql: `INSERT OR IGNORE INTO care_appointments (
            id, booking_ref, patient_user_id, practitioner_id, facility_id, affiliation_id,
            appointment_date, slot_start, slot_end, status, estimated_wait_minutes, delay_minutes,
            arrival_instructions, fee_ugx
          ) VALUES (
            'prac_care_appt_2', 'PB-CARE-DEMO2', 'prac_cust_amina',
            'prac_care_doc_david', 'prac_care_fac_nakasero', 'prac_care_aff_3',
            ?, '11:00', '11:30', 'requested', 15, 0,
            'Awaiting confirmation from Nakasero Specialist Hospital.', 80000
          )`,
    args: [tomorrow],
  });

  statements.push({
    sql: `INSERT OR IGNORE INTO care_notifications (id, recipient_user_id, appointment_id, channel, notification_type, title, message, discreet_ref, status)
          VALUES (
            'prac_care_notif_1', 'prac_cust_amina', 'prac_care_appt_1', 'in_app', 'appointment_confirmed',
            'Appointment confirmed', 'Your Practice appointment PB-CARE-DEMO1 at Kololo Family Clinic is confirmed. Ticket A01.', 'PB-CARE-DEMO1', 'sent'
          )`,
    args: [],
  });

  // 6. Wave 1 Tables (Display Token, Diagnostics Directory, UNEPI Reminders, Family Care Wallet)
  if (await hasTable("care_display_tokens")) {
    statements.push({
      sql: `INSERT OR IGNORE INTO care_display_tokens (id, facility_id, token, room_label, is_active, created_by_user_id)
            VALUES ('prac_care_disp_1', 'prac_care_fac_kololo', 'DISP-PRAC-KOLOLO', 'Main Waiting Room', 1, 'prac_partner_1')`,
      args: [],
    });
  }

  if (await hasTable("care_facility_services")) {
    const services = [
      ["prac_care_svc_1", "prac_care_fac_kololo", "laboratory", "Complete Blood Count (CBC)", 25000, 0, "No fasting required", "2 hours", "available"],
      ["prac_care_svc_2", "prac_care_fac_kololo", "laboratory", "Malaria Rapid Diagnostic Test (RDT)", 10000, 0, "Walk-in available", "20 mins", "available"],
      ["prac_care_svc_3", "prac_care_fac_nakasero", "imaging", "Obstetric / Abdominal Ultrasound", 60000, 0, "Drink 2 glasses of water 1 hour before scan", "30 mins", "available"],
      ["prac_care_svc_4", "prac_care_fac_nakasero", "imaging", "Digital Chest X-Ray", 45000, 0, "Remove metal jewellery before exam", "1 hour", "available"],
      ["prac_care_svc_5", "prac_care_fac_kololo", "dental", "Dental Checkup & Scaling", 80000, 1, "Brush normally before visit", "45 mins", "available"],
      ["prac_care_svc_6", "prac_care_fac_nakasero", "laboratory", "Full Lipid Profile", 55000, 0, "Fast 8–10 hours; water permitted", "Same day", "reagents_out"],
    ] as const;
    for (const s of services) {
      statements.push({
        sql: `INSERT OR IGNORE INTO care_facility_services (
                id, facility_id, category, service_name, price_ugx, is_estimate, prep_instructions, turnaround_text, availability_status, updated_by_user_id
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'prac_partner_1')`,
        args: [...s],
      });
    }
  }

  if (await hasTable("care_reminder_schedules")) {
    statements.push(
      {
        sql: `INSERT OR IGNORE INTO care_reminder_schedules (id, user_id, dependant_id, schedule_type, title, due_date, preferred_language, status)
              VALUES ('prac_care_rem_1', 'prac_cust_amina', 'prac_care_dep_kato', 'unepi_immunization', 'UNEPI 9 Months (Measles-Rubella 1, Yellow Fever)', ?, 'en', 'scheduled')`,
        args: [tomorrow],
      },
      {
        sql: `INSERT OR IGNORE INTO care_reminder_schedules (id, user_id, dependant_id, schedule_type, title, due_date, preferred_language, status)
              VALUES ('prac_care_rem_2', 'prac_cust_amina', 'prac_care_dep_kato', 'unepi_immunization', 'UNEPI 18 Months (Measles-Rubella 2)', '2027-05-15', 'lg', 'scheduled')`,
        args: [],
      },
    );
  }

  if (await hasTable("care_family_wallets")) {
    statements.push(
      {
        sql: `INSERT OR IGNORE INTO care_family_wallets (id, sponsor_user_id, beneficiary_label, dependant_id, balance_ugx, monthly_limit_ugx, status)
              VALUES ('prac_care_fw_1', 'prac_cust_amina', 'Mum — Entebbe', NULL, 150000, 500000, 'active')`,
        args: [],
      },
      {
        sql: `INSERT OR IGNORE INTO care_family_wallet_ledger (id, wallet_id, entry_type, amount_ugx, facility_id, facility_name, receipt_ref)
              VALUES ('prac_care_fwl_1', 'prac_care_fw_1', 'topup', 200000, NULL, 'Sponsor Top-Up', 'CARE-TOPUP-PRAC1')`,
        args: [],
      },
      {
        sql: `INSERT OR IGNORE INTO care_family_wallet_ledger (id, wallet_id, entry_type, amount_ugx, facility_id, facility_name, receipt_ref)
              VALUES ('prac_care_fwl_2', 'prac_care_fw_1', 'facility_settlement', 50000, 'prac_care_fac_entebbe', 'Lakeview Consulting Rooms', 'CARE-PAY-PRAC1')`,
        args: [],
      },
    );
  }

  await runSeed(statements);
}
