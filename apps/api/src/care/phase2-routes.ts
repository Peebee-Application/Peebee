import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { requireAuth, type RequestUser } from "../auth/middleware.js";
import { isCareFeatureEnabled } from "./flags.js";

/**
 * Peebee Care Phase 2 Routes:
 * Clinical Intake & Records, Doctor-Assisted Remote Consultations,
 * Digital Prescriptions & Referrals, NDA Pharmacy Fulfillment,
 * Insurance/Employer Coverage & Claims, and Feature-Phone USSD.
 *
 * ALL clinical/pharmacy/insurance endpoints are server-gated OFF in production
 * by default. Synthetic sandbox testing requires `care_sandbox_mode_enabled`
 * AND `is_synthetic_sandbox: true`.
 */
export const carePhase2Routes = new Hono();

carePhase2Routes.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
});

function getUserId(c: { get: (key: "user") => RequestUser | undefined }): string {
  return String(c.get("user")?.sub ?? "");
}

function makeRef(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

async function hasActiveConsent(patientUserId: string, scope: string, practitionerId?: string): Promise<boolean> {
  const res = practitionerId
    ? await db.execute({
        sql: `SELECT 1 FROM care_clinical_consents
              WHERE patient_user_id = ? AND scope = ? AND status = 'active'
                AND (practitioner_id IS NULL OR practitioner_id = ?)
              LIMIT 1`,
        args: [patientUserId, scope, practitionerId],
      })
    : await db.execute({
        sql: `SELECT 1 FROM care_clinical_consents
              WHERE patient_user_id = ? AND scope = ? AND status = 'active'
              LIMIT 1`,
        args: [patientUserId, scope],
      });
  return res.rows.length > 0;
}

async function getVerifiedPractitionerForUser(userId: string): Promise<{ id: string; registration_number: string } | null> {
  const res = await db.execute({
    sql: `SELECT id, registration_number FROM care_practitioners
          WHERE user_id = ? AND verification_status = 'verified' LIMIT 1`,
    args: [userId],
  });
  if (!res.rows.length) return null;
  return {
    id: String(res.rows[0].id),
    registration_number: String(res.rows[0].registration_number),
  };
}

async function logClinicalAccess(encounterId: string, actorUserId: string, actorRole: string, action: "view" | "create" | "amend" | "export", reason = "") {
  await db.execute({
    sql: `INSERT INTO care_clinical_access_logs (id, encounter_id, actor_user_id, actor_role, action, reason)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [newId("care"), encounterId, actorUserId, actorRole, action, reason],
  });
}

// ============================================================================
// CONSENT MANAGEMENT (Patient-owned, revocable anytime)
// ============================================================================

carePhase2Routes.use("/clinical/*", requireAuth);
carePhase2Routes.use("/pharmacy/*", requireAuth);
carePhase2Routes.use("/insurance/*", requireAuth);

carePhase2Routes.get("/clinical/consents", async (c) => {
  const res = await db.execute({
    sql: `SELECT id, practitioner_id, facility_id, scope, status, granted_at, revoked_at
          FROM care_clinical_consents WHERE patient_user_id = ? ORDER BY granted_at DESC`,
    args: [getUserId(c)],
  });
  return c.json({ consents: res.rows });
});

carePhase2Routes.post("/clinical/consents", async (c) => {
  const body = z
    .object({
      practitioner_id: z.string().optional(),
      facility_id: z.string().optional(),
      scope: z.enum(["intake", "records", "remote_consult", "pharmacy", "insurance"]),
    })
    .parse(await c.req.json());
  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_clinical_consents (id, patient_user_id, practitioner_id, facility_id, scope, status)
          VALUES (?, ?, ?, ?, ?, 'active')`,
    args: [id, getUserId(c), body.practitioner_id ?? null, body.facility_id ?? null, body.scope],
  });
  return c.json({ id, status: "active" }, 201);
});

carePhase2Routes.post("/clinical/consents/:id/revoke", async (c) => {
  const id = c.req.param("id");
  const res = await db.execute({
    sql: `UPDATE care_clinical_consents SET status = 'revoked', revoked_at = datetime('now')
          WHERE id = ? AND patient_user_id = ? AND status = 'active'`,
    args: [id, getUserId(c)],
  });
  if (res.rowsAffected === 0) return c.json({ error: "Consent not found or already revoked" }, 404);
  return c.json({ id, status: "revoked" });
});

// ============================================================================
// CLINICAL INTAKE, ENCOUNTERS, REMOTE CONSULTATIONS, ATTACHMENTS & REFERRALS
// ============================================================================

carePhase2Routes.get("/clinical/encounters", async (c) => {
  const isSandbox = c.req.query("sandbox") === "1";
  const gate = await isCareFeatureEnabled("care_clinical_intake_enabled", { isSandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const userId = getUserId(c);
  const practitioner = await getVerifiedPractitionerForUser(userId);
  const res = practitioner
    ? await db.execute({
        sql: `SELECT e.* FROM care_clinical_encounters e
              WHERE e.practitioner_id = ? OR e.patient_user_id = ?
              ORDER BY e.created_at DESC LIMIT 50`,
        args: [practitioner.id, userId],
      })
    : await db.execute({
        sql: `SELECT * FROM care_clinical_encounters WHERE patient_user_id = ? ORDER BY created_at DESC LIMIT 50`,
        args: [userId],
      });

  for (const row of res.rows) {
    await logClinicalAccess(String(row.id), userId, practitioner ? "practitioner" : "patient", "view", "encounter_list");
  }
  return c.json({ encounters: res.rows });
});

carePhase2Routes.post("/clinical/encounters", async (c) => {
  const body = z
    .object({
      appointment_id: z.string().optional(),
      patient_user_id: z.string().min(1),
      practitioner_id: z.string().min(1),
      facility_id: z.string().min(1),
      encounter_type: z.enum(["in_person", "remote_video", "remote_audio", "remote_chat"]).default("in_person"),
      chief_complaint: z.string().default(""),
      symptoms: z.array(z.string()).default([]),
      allergies: z.array(z.string()).default([]),
      medications: z.array(z.string()).default([]),
      prior_treatments: z.string().default(""),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const flag = body.encounter_type === "in_person" ? "care_clinical_intake_enabled" : "care_remote_consultations_enabled";
  const gate = await isCareFeatureEnabled(flag, { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const scope = body.encounter_type === "in_person" ? "intake" : "remote_consult";
  const consentOk = await hasActiveConsent(body.patient_user_id, scope, body.practitioner_id);
  if (!consentOk) {
    return c.json({ error: "Active patient consent is required before creating a clinical encounter." }, 403);
  }

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_clinical_encounters (
            id, appointment_id, patient_user_id, practitioner_id, facility_id, encounter_type,
            chief_complaint, symptoms_json, allergies_json, medications_json, prior_treatments, is_synthetic_sandbox
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      body.appointment_id ?? null,
      body.patient_user_id,
      body.practitioner_id,
      body.facility_id,
      body.encounter_type,
      body.chief_complaint,
      JSON.stringify(body.symptoms),
      JSON.stringify(body.allergies),
      JSON.stringify(body.medications),
      body.prior_treatments,
      body.is_synthetic_sandbox ? 1 : 0,
    ],
  });
  await logClinicalAccess(id, getUserId(c), getUserId(c) === body.patient_user_id ? "patient" : "practitioner", "create", "clinical_intake");
  return c.json({ id, status: "intake_pending" }, 201);
});

carePhase2Routes.post("/clinical/encounters/:id/accept", async (c) => {
  const id = c.req.param("id");
  const body = z.object({ is_synthetic_sandbox: z.boolean().default(false) }).parse(await c.req.json().catch(() => ({})));
  const gate = await isCareFeatureEnabled("care_remote_consultations_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const practitioner = await getVerifiedPractitionerForUser(getUserId(c));
  if (!practitioner) return c.json({ error: "Only verified practitioners can accept consultations." }, 403);

  const res = await db.execute({
    sql: `UPDATE care_clinical_encounters SET status = 'in_progress', updated_at = datetime('now')
          WHERE id = ? AND practitioner_id = ?`,
    args: [id, practitioner.id],
  });
  if (res.rowsAffected === 0) return c.json({ error: "Encounter not found for this practitioner." }, 404);
  await logClinicalAccess(id, getUserId(c), "practitioner", "amend", "accepted_remote_consult");
  return c.json({ id, status: "in_progress" });
});

carePhase2Routes.post("/clinical/encounters/:id/notes", async (c) => {
  const id = c.req.param("id");
  const body = z
    .object({
      clinical_notes_encrypted: z.string().min(1),
      status: z.enum(["in_progress", "completed", "referred"]).default("completed"),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_clinical_intake_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const practitioner = await getVerifiedPractitionerForUser(getUserId(c));
  if (!practitioner) return c.json({ error: "Only verified practitioners can sign clinical notes." }, 403);

  const res = await db.execute({
    sql: `UPDATE care_clinical_encounters
          SET clinical_notes_encrypted = ?, status = ?, clinician_signed_at = datetime('now'), updated_at = datetime('now')
          WHERE id = ? AND practitioner_id = ?`,
    args: [body.clinical_notes_encrypted, body.status, id, practitioner.id],
  });
  if (res.rowsAffected === 0) return c.json({ error: "Encounter not found for this practitioner." }, 404);
  await logClinicalAccess(id, getUserId(c), "practitioner", "amend", "clinician_signed_notes");
  return c.json({ id, status: body.status, signed: true });
});

carePhase2Routes.post("/clinical/encounters/:id/attachments", async (c) => {
  if (!(await hasTable("care_clinical_attachments"))) {
    return c.json({ error: "Migration 0363_peebee_care_completion.sql not yet applied." }, 503);
  }
  const encounterId = c.req.param("id");
  const body = z
    .object({
      file_name: z.string().min(1),
      mime_type: z.string().min(3),
      storage_key: z.string().min(3),
      description: z.string().default(""),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_clinical_intake_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const encRes = await db.execute({ sql: `SELECT patient_user_id FROM care_clinical_encounters WHERE id = ?`, args: [encounterId] });
  if (!encRes.rows.length) return c.json({ error: "Encounter not found" }, 404);

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_clinical_attachments (id, encounter_id, patient_user_id, uploaded_by_user_id, file_name, mime_type, storage_key, description, is_synthetic_sandbox)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, encounterId, String(encRes.rows[0].patient_user_id), getUserId(c), body.file_name, body.mime_type, body.storage_key, body.description, body.is_synthetic_sandbox ? 1 : 0],
  });
  await logClinicalAccess(encounterId, getUserId(c), "patient", "amend", "attachment_uploaded");
  return c.json({ id, encounter_id: encounterId }, 201);
});

carePhase2Routes.post("/clinical/referrals", async (c) => {
  if (!(await hasTable("care_referrals"))) {
    return c.json({ error: "Migration 0363_peebee_care_completion.sql not yet applied." }, 503);
  }
  const body = z
    .object({
      encounter_id: z.string().min(1),
      patient_user_id: z.string().min(1),
      from_facility_id: z.string().min(1),
      target_facility_name: z.string().min(2),
      referral_type: z.enum(["specialist", "laboratory", "imaging", "hospital_admission", "urgent_care"]),
      clinical_summary_encrypted: z.string().default(""),
      urgency: z.enum(["routine", "urgent", "emergency"]).default("routine"),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_clinical_intake_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const practitioner = await getVerifiedPractitionerForUser(getUserId(c));
  if (!practitioner) return c.json({ error: "Only verified practitioners can issue referrals." }, 403);

  const id = newId("care");
  const referralRef = makeRef("REF");
  await db.execute({
    sql: `INSERT INTO care_referrals (id, referral_ref, encounter_id, patient_user_id, practitioner_id, from_facility_id, target_facility_name, referral_type, clinical_summary_encrypted, urgency, is_synthetic_sandbox)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, referralRef, body.encounter_id, body.patient_user_id, practitioner.id, body.from_facility_id, body.target_facility_name, body.referral_type, body.clinical_summary_encrypted, body.urgency, body.is_synthetic_sandbox ? 1 : 0],
  });
  await logClinicalAccess(body.encounter_id, getUserId(c), "practitioner", "amend", `referral_${referralRef}`);
  return c.json({ id, referral_ref: referralRef, status: "issued" }, 201);
});

// ============================================================================
// DIGITAL PRESCRIPTIONS & IMMUTABLE AMENDMENT HISTORY
// ============================================================================

carePhase2Routes.get("/clinical/prescriptions", async (c) => {
  const isSandbox = c.req.query("sandbox") === "1";
  const gate = await isCareFeatureEnabled("care_prescriptions_enabled", { isSandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const res = await db.execute({
    sql: `SELECT * FROM care_prescriptions WHERE patient_user_id = ? ORDER BY created_at DESC LIMIT 50`,
    args: [getUserId(c)],
  });
  return c.json({ prescriptions: res.rows });
});

carePhase2Routes.post("/clinical/prescriptions", async (c) => {
  const body = z
    .object({
      encounter_id: z.string().min(1),
      patient_user_id: z.string().min(1),
      practitioner_id: z.string().min(1),
      prescriber_reg_number: z.string().min(2),
      facility_id: z.string().min(1),
      medications: z.array(z.record(z.string(), z.unknown())).min(1),
      instructions: z.string().default(""),
      limitations: z.string().default(""),
      valid_until: z.string().min(8),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_prescriptions_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const practitioner = await getVerifiedPractitionerForUser(getUserId(c));
  if (!practitioner || practitioner.id !== body.practitioner_id) {
    return c.json({ error: "Only the signed-in verified prescriber may issue a prescription." }, 403);
  }

  const id = newId("care");
  const rxRef = makeRef("RX");
  const smsCode = Math.random().toString(36).slice(2, 8).toUpperCase();
  await db.execute({
    sql: `INSERT INTO care_prescriptions (
            id, rx_ref, encounter_id, patient_user_id, practitioner_id, prescriber_reg_number,
            facility_id, medications_json, instructions, limitations, valid_until, discreet_sms_code, is_synthetic_sandbox
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      rxRef,
      body.encounter_id,
      body.patient_user_id,
      practitioner.id,
      practitioner.registration_number,
      body.facility_id,
      JSON.stringify(body.medications),
      body.instructions,
      body.limitations,
      body.valid_until,
      smsCode,
      body.is_synthetic_sandbox ? 1 : 0,
    ],
  });

  // Discreet notification: NEVER discloses diagnosis or medication names
  await db.execute({
    sql: `INSERT INTO care_notifications (id, recipient_user_id, channel, notification_type, title, message, discreet_ref, status)
          VALUES (?, ?, 'sms', 'prescription_issued', 'Care document ready', ?, ?, 'sent')`,
    args: [
      newId("care"),
      body.patient_user_id,
      `Your clinician has issued a Care document. Reference: ${rxRef}. Present your code at an authorized pharmacy.`,
      rxRef,
    ],
  });

  return c.json({ id, rx_ref: rxRef, discreet_sms_code: smsCode }, 201);
});

carePhase2Routes.post("/clinical/prescriptions/:id/amend", async (c) => {
  if (!(await hasTable("care_prescription_amendments"))) {
    return c.json({ error: "Migration 0363_peebee_care_completion.sql not yet applied." }, 503);
  }
  const rxId = c.req.param("id");
  const body = z
    .object({
      medications: z.array(z.record(z.string(), z.unknown())).min(1),
      reason: z.string().min(3),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_prescriptions_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const practitioner = await getVerifiedPractitionerForUser(getUserId(c));
  if (!practitioner) return c.json({ error: "Only verified practitioners may amend prescriptions." }, 403);

  const existing = await db.execute({
    sql: `SELECT medications_json, status FROM care_prescriptions WHERE id = ? AND practitioner_id = ?`,
    args: [rxId, practitioner.id],
  });
  if (!existing.rows.length) return c.json({ error: "Prescription not found for this prescriber." }, 404);
  if (existing.rows[0].status === "dispensed" || existing.rows[0].status === "cancelled") {
    return c.json({ error: "Cannot amend a dispensed or cancelled prescription." }, 409);
  }

  await db.execute({
    sql: `INSERT INTO care_prescription_amendments (id, prescription_id, amended_by_practitioner_id, previous_medications_json, new_medications_json, reason)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [newId("care"), rxId, practitioner.id, String(existing.rows[0].medications_json), JSON.stringify(body.medications), body.reason],
  });
  await db.execute({
    sql: `UPDATE care_prescriptions SET medications_json = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [JSON.stringify(body.medications), rxId],
  });
  return c.json({ id: rxId, amended: true });
});

carePhase2Routes.post("/clinical/prescriptions/:id/cancel", async (c) => {
  const rxId = c.req.param("id");
  const body = z.object({ is_synthetic_sandbox: z.boolean().default(false) }).parse(await c.req.json().catch(() => ({})));
  const gate = await isCareFeatureEnabled("care_prescriptions_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const practitioner = await getVerifiedPractitionerForUser(getUserId(c));
  if (!practitioner) return c.json({ error: "Only verified practitioners may cancel prescriptions." }, 403);

  const res = await db.execute({
    sql: `UPDATE care_prescriptions SET status = 'cancelled', updated_at = datetime('now')
          WHERE id = ? AND practitioner_id = ? AND status IN ('active', 'partially_dispensed')`,
    args: [rxId, practitioner.id],
  });
  if (res.rowsAffected === 0) return c.json({ error: "Prescription cannot be cancelled." }, 400);
  return c.json({ id: rxId, status: "cancelled" });
});

// ============================================================================
// NDA-VERIFIED PHARMACY FULFILLMENT (Duplicate Prevention + Partial Support)
// ============================================================================

carePhase2Routes.post("/pharmacy/verify-rx", async (c) => {
  const body = z
    .object({
      rx_ref: z.string().min(3),
      discreet_sms_code: z.string().min(4),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_pharmacy_fulfillment_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const rxRes = await db.execute({
    sql: `SELECT id, rx_ref, patient_user_id, prescriber_reg_number, medications_json, instructions, limitations, valid_until, status
          FROM care_prescriptions WHERE rx_ref = ? AND discreet_sms_code = ?`,
    args: [body.rx_ref, body.discreet_sms_code],
  });
  if (!rxRes.rows.length) return c.json({ error: "Prescription reference or verification code invalid." }, 404);
  const rx = rxRes.rows[0];

  const consentOk = await hasActiveConsent(String(rx.patient_user_id), "pharmacy");
  if (!consentOk) {
    return c.json({ error: "Patient pharmacy consent is required before retrieving this prescription." }, 403);
  }
  if (rx.status === "dispensed" || rx.status === "cancelled" || rx.status === "expired") {
    return c.json({ error: `Prescription is ${String(rx.status)} and cannot be dispensed.` }, 409);
  }

  return c.json({ prescription: rx });
});

carePhase2Routes.post("/pharmacy/fulfillments", async (c) => {
  const body = z
    .object({
      prescription_id: z.string().min(1),
      pharmacy_store_id: z.string().min(1),
      nda_license_number: z.string().min(2),
      status: z.enum(["confirmed", "partial", "fulfilled", "flagged"]),
      supplied_items: z.array(z.record(z.string(), z.unknown())).default([]),
      prescriber_flag_note: z.string().default(""),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_pharmacy_fulfillment_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  // Prevent duplicate fulfillment
  const rxRes = await db.execute({ sql: `SELECT status FROM care_prescriptions WHERE id = ?`, args: [body.prescription_id] });
  if (!rxRes.rows.length) return c.json({ error: "Prescription not found" }, 404);
  if (rxRes.rows[0].status === "dispensed" || rxRes.rows[0].status === "cancelled") {
    return c.json({ error: "Duplicate fulfillment prevented: prescription is already closed." }, 409);
  }

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_pharmacy_fulfillments (id, prescription_id, pharmacy_store_id, pharmacist_user_id, nda_license_number, status, supplied_items_json, prescriber_flag_note, fulfilled_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? IN ('fulfilled', 'partial') THEN datetime('now') ELSE NULL END)`,
    args: [id, body.prescription_id, body.pharmacy_store_id, getUserId(c), body.nda_license_number, body.status, JSON.stringify(body.supplied_items), body.prescriber_flag_note, body.status],
  });

  if (body.status === "fulfilled" || body.status === "partial") {
    await db.execute({
      sql: `UPDATE care_prescriptions SET status = ?, updated_at = datetime('now') WHERE id = ?`,
      args: [body.status === "fulfilled" ? "dispensed" : "partially_dispensed", body.prescription_id],
    });
  }

  return c.json({ id, status: body.status }, 201);
});

// ============================================================================
// INSURANCE & EMPLOYER COVERAGE / ELIGIBILITY / CLAIMS (Employer Privacy Wall)
// ============================================================================

carePhase2Routes.post("/insurance/eligibility", async (c) => {
  const body = z
    .object({
      policy_number: z.string().min(3),
      estimated_fee_ugx: z.number().int().min(0),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_insurance_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const res = await db.execute({
    sql: `SELECT p.*, i.name AS insurer_name, i.ira_license_number
          FROM care_insurance_policies p
          JOIN care_insurers i ON i.id = p.insurer_id
          WHERE p.policy_number = ? AND p.status = 'active' AND i.status = 'active'`,
    args: [body.policy_number],
  });
  if (!res.rows.length) return c.json({ eligible: false, reason: "Active policy not found" }, 404);
  const pol = res.rows[0];
  const copayPercent = Math.min(100, Math.max(0, Number(pol.copay_percent ?? 20)));
  const patientCopayUgx = Math.round((body.estimated_fee_ugx * copayPercent) / 100);
  const insurerCoveredUgx = Math.max(0, body.estimated_fee_ugx - patientCopayUgx);

  return c.json({
    eligible: true,
    policy_id: pol.id,
    insurer_id: pol.insurer_id,
    insurer_name: pol.insurer_name,
    valid_until: pol.valid_until,
    copay_percent: copayPercent,
    estimated_fee_ugx: body.estimated_fee_ugx,
    patient_copay_ugx: patientCopayUgx,
    insurer_covered_ugx: insurerCoveredUgx,
    note: "Insured does not mean automatically free. Patient responsibility is displayed prior to charge.",
  });
});

carePhase2Routes.post("/insurance/claims", async (c) => {
  const body = z
    .object({
      policy_id: z.string().min(1),
      insurer_id: z.string().min(1),
      encounter_id: z.string().min(1),
      facility_id: z.string().min(1),
      total_amount_ugx: z.number().int().min(0),
      insurer_covered_ugx: z.number().int().min(0),
      patient_copay_ugx: z.number().int().min(0),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_insurance_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const id = newId("care");
  const claimRef = makeRef("CLM");
  await db.execute({
    sql: `INSERT INTO care_insurance_claims (id, claim_ref, policy_id, insurer_id, encounter_id, facility_id, total_amount_ugx, insurer_covered_ugx, patient_copay_ugx, status, is_synthetic_sandbox)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?)`,
    args: [id, claimRef, body.policy_id, body.insurer_id, body.encounter_id, body.facility_id, body.total_amount_ugx, body.insurer_covered_ugx, body.patient_copay_ugx, body.is_synthetic_sandbox ? 1 : 0],
  });
  return c.json({ id, claim_ref: claimRef, status: "submitted" }, 201);
});

carePhase2Routes.post("/insurance/claims/:id/adjudicate", async (c) => {
  const id = c.req.param("id");
  const body = z
    .object({
      status: z.enum(["preauthorized", "approved", "rejected", "paid", "appealed"]),
      rejection_reason: z.string().default(""),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_insurance_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const res = await db.execute({
    sql: `UPDATE care_insurance_claims SET status = ?, rejection_reason = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [body.status, body.rejection_reason, id],
  });
  if (res.rowsAffected === 0) return c.json({ error: "Claim not found" }, 404);
  return c.json({ id, status: body.status });
});

// ============================================================================
// FEATURE-PHONE USSD & DISCREET SMS WORKFLOW (Low-Bandwidth Accessibility)
// ============================================================================

carePhase2Routes.post("/ussd/session", async (c) => {
  const gate = await isCareFeatureEnabled("care_appointments_enabled");
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const body = z
    .object({
      session_code: z.string().min(3),
      phone_hash: z.string().min(6),
      input: z.string().default(""),
    })
    .parse(await c.req.json());

  if (await hasTable("care_ussd_sessions")) {
    await db.execute({
      sql: `INSERT INTO care_ussd_sessions (id, session_code, phone_hash, current_step, payload_json, status)
            VALUES (?, ?, ?, ?, ?, 'active')
            ON CONFLICT(session_code) DO UPDATE SET current_step = excluded.current_step, payload_json = excluded.payload_json, updated_at = datetime('now')`,
      args: [newId("care"), body.session_code, body.phone_hash, body.input || "menu", JSON.stringify({ last_input: body.input })],
    });
  }

  if (!body.input) {
    return c.json({
      continue: true,
      text: "CON Welcome to Peebee Care\n1. Check appointment status\n2. Find verified clinic by district\n3. Emergency guidance",
    });
  }
  if (body.input === "3") {
    return c.json({
      continue: false,
      text: "END If you have chest pain, severe bleeding, difficulty breathing, or sudden collapse, go immediately to the nearest emergency hospital or call Uganda Emergency Services (911 / 999).",
    });
  }
  if (body.input.startsWith("1*")) {
    const ref = body.input.slice(2).trim().toUpperCase();
    const res = await db.execute({
      sql: `SELECT booking_ref, appointment_date, slot_start, status, delay_minutes FROM care_appointments WHERE booking_ref = ? LIMIT 1`,
      args: [ref],
    });
    if (!res.rows.length) {
      return c.json({ continue: false, text: `END Reference ${ref} not found. Check your booking reference and try again.` });
    }
    const a = res.rows[0];
    const delayTxt = Number(a.delay_minutes ?? 0) > 0 ? ` Delay: ${a.delay_minutes}m.` : "";
    return c.json({
      continue: false,
      text: `END Ref ${String(a.booking_ref)}: ${String(a.status).toUpperCase()} on ${String(a.appointment_date)} at ${String(a.slot_start)}.${delayTxt}`,
    });
  }
  return c.json({
    continue: true,
    text: "CON Enter 1*BOOKING_REF to check your booking, or 3 for emergency guidance.",
  });
});
