import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { requireAuth, type RequestUser } from "../auth/middleware.js";
import { isCareFeatureEnabled } from "./flags.js";

/**
 * Peebee Care Wave 2 & Wave 3 Routes:
 * - Longitudinal Patient Health Vault & Time-Limited Consent Sharing (Gated OFF)
 * - Home-Based Care & Licensed Nursing Visits (Gated OFF)
 * - Chronic-Care Repeat Prescription Refill Subscriptions (Gated OFF)
 * - Anonymized Facility Operational Analytics (Phase 1 safe, zero PII)
 */
export const careWave2Routes = new Hono();

careWave2Routes.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
});

function getUserId(c: { get: (key: "user") => RequestUser | undefined }): string {
  return String(c.get("user")?.sub ?? "");
}

function getUserName(c: { get: (key: "user") => RequestUser | undefined }): string {
  return String(c.get("user")?.name ?? "User");
}

function makeRef(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

async function hasFacilityAccess(userId: string, facilityId: string): Promise<boolean> {
  const res = await db.execute({
    sql: `SELECT 1 FROM care_facilities WHERE id = ? AND owner_user_id = ?
          UNION ALL
          SELECT 1 FROM care_facility_staff WHERE facility_id = ? AND user_id = ? AND status = 'active'
          LIMIT 1`,
    args: [facilityId, userId, facilityId, userId],
  });
  return res.rows.length > 0;
}

// ============================================================================
// 1. LONGITUDINAL PATIENT HEALTH VAULT & TIME-LIMITED CONSENT SHARING (GATED OFF)
// ============================================================================

careWave2Routes.get("/vault/documents", requireAuth, async (c) => {
  const isSandbox = c.req.query("sandbox") === "1";
  const gate = await isCareFeatureEnabled("care_health_vault_enabled", { isSandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);
  if (!(await hasTable("care_vault_documents"))) return c.json({ documents: [] });

  const res = await db.execute({
    sql: `SELECT id, dependant_id, document_type, title, issuer_name, mime_type, issued_date, created_at
          FROM care_vault_documents WHERE patient_user_id = ? ORDER BY created_at DESC LIMIT 100`,
    args: [getUserId(c)],
  });
  return c.json({ documents: res.rows });
});

careWave2Routes.post("/vault/documents", requireAuth, async (c) => {
  const body = z
    .object({
      dependant_id: z.string().optional(),
      document_type: z.enum(["lab_result", "imaging", "vaccination_card", "allergy_card", "discharge_summary", "other"]),
      title: z.string().min(2),
      issuer_name: z.string().default(""),
      storage_key: z.string().min(3),
      mime_type: z.string().default("application/pdf"),
      issued_date: z.string().optional(),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_health_vault_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);
  if (!(await hasTable("care_vault_documents"))) return c.json({ error: "Vault requires migration 0365." }, 503);

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_vault_documents (id, patient_user_id, dependant_id, document_type, title, issuer_name, storage_key, mime_type, issued_date, is_synthetic_sandbox)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, getUserId(c), body.dependant_id ?? null, body.document_type, body.title, body.issuer_name, body.storage_key, body.mime_type, body.issued_date ?? null, body.is_synthetic_sandbox ? 1 : 0],
  });
  await db.execute({
    sql: `INSERT INTO care_vault_access_logs (id, document_id, patient_user_id, actor_user_id, actor_name, action)
          VALUES (?, ?, ?, ?, ?, 'upload')`,
    args: [newId("care"), id, getUserId(c), getUserId(c), getUserName(c)],
  });
  return c.json({ id, document_type: body.document_type, title: body.title }, 201);
});

careWave2Routes.post("/vault/share-grants", requireAuth, async (c) => {
  const body = z
    .object({
      practitioner_id: z.string().min(1),
      scopes: z.array(z.enum(["lab_result", "imaging", "vaccination_card", "allergy_card", "discharge_summary", "other"])).min(1),
      duration_minutes: z.number().int().min(15).max(1440).default(120),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_health_vault_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);
  if (!(await hasTable("care_share_grants"))) return c.json({ error: "Vault sharing requires migration 0365." }, 503);

  const id = newId("care");
  const passCode = `${makeRef("PASS")}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const expiresAt = new Date(Date.now() + body.duration_minutes * 60 * 1000).toISOString();

  await db.execute({
    sql: `INSERT INTO care_share_grants (id, pass_code, patient_user_id, practitioner_id, scopes_json, expires_at, status, is_synthetic_sandbox)
          VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
    args: [id, passCode, getUserId(c), body.practitioner_id, JSON.stringify(body.scopes), expiresAt, body.is_synthetic_sandbox ? 1 : 0],
  });
  return c.json({ id, pass_code: passCode, expires_at: expiresAt, status: "active" }, 201);
});

careWave2Routes.post("/vault/share-grants/:id/revoke", requireAuth, async (c) => {
  const id = c.req.param("id") ?? "";
  const res = await db.execute({
    sql: `UPDATE care_share_grants SET status = 'revoked', revoked_at = datetime('now')
          WHERE id = ? AND patient_user_id = ? AND status = 'active'`,
    args: [id, getUserId(c)],
  });
  if (res.rowsAffected === 0) return c.json({ error: "Share grant not found or already revoked." }, 404);
  await db.execute({
    sql: `INSERT INTO care_vault_access_logs (id, share_grant_id, patient_user_id, actor_user_id, actor_name, action)
          VALUES (?, ?, ?, ?, ?, 'revoke')`,
    args: [newId("care"), id, getUserId(c), getUserId(c), getUserName(c)],
  });
  return c.json({ id, status: "revoked" });
});

careWave2Routes.get("/vault/shared/:passCode", requireAuth, async (c) => {
  const isSandbox = c.req.query("sandbox") === "1";
  const gate = await isCareFeatureEnabled("care_health_vault_enabled", { isSandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const passCode = c.req.param("passCode") ?? "";
  const userId = getUserId(c);

  const pracRes = await db.execute({
    sql: `SELECT id, full_name FROM care_practitioners WHERE user_id = ? AND verification_status = 'verified' LIMIT 1`,
    args: [userId],
  });
  if (!pracRes.rows.length) return c.json({ error: "Only verified practitioners can open shared vault passes." }, 403);
  const practitionerId = String(pracRes.rows[0].id);
  const practitionerName = String(pracRes.rows[0].full_name);

  const grantRes = await db.execute({
    sql: `SELECT * FROM care_share_grants
          WHERE pass_code = ? AND practitioner_id = ? AND status = 'active' AND expires_at >= ?
          LIMIT 1`,
    args: [passCode, practitionerId, new Date().toISOString()],
  });
  if (!grantRes.rows.length) return c.json({ error: "Share pass is invalid, revoked, or expired." }, 403);
  const grant = grantRes.rows[0];
  const allowedScopes = new Set<string>(JSON.parse(String(grant.scopes_json ?? "[]")));

  const docsRes = await db.execute({
    sql: `SELECT id, document_type, title, issuer_name, mime_type, issued_date, created_at
          FROM care_vault_documents WHERE patient_user_id = ? ORDER BY created_at DESC`,
    args: [grant.patient_user_id],
  });
  const visibleDocs = docsRes.rows.filter((d) => allowedScopes.has(String(d.document_type)));

  for (const doc of visibleDocs) {
    await db.execute({
      sql: `INSERT INTO care_vault_access_logs (id, share_grant_id, document_id, patient_user_id, actor_user_id, actor_name, action)
            VALUES (?, ?, ?, ?, ?, ?, 'view_shared')`,
      args: [newId("care"), grant.id, doc.id, grant.patient_user_id, userId, practitionerName],
    });
  }

  return c.json({ grant_id: grant.id, expires_at: grant.expires_at, documents: visibleDocs });
});

careWave2Routes.get("/vault/access-logs", requireAuth, async (c) => {
  if (!(await hasTable("care_vault_access_logs"))) return c.json({ logs: [] });
  const res = await db.execute({
    sql: `SELECT id, share_grant_id, document_id, actor_name, action, created_at
          FROM care_vault_access_logs WHERE patient_user_id = ? ORDER BY created_at DESC LIMIT 100`,
    args: [getUserId(c)],
  });
  return c.json({ logs: res.rows });
});

// ============================================================================
// 2. HOME-BASED CARE & LICENSED NURSING VISITS (GATED OFF)
// ============================================================================

careWave2Routes.post("/home-visits", requireAuth, async (c) => {
  const body = z
    .object({
      clinician_user_id: z.string().min(1),
      clinician_council: z.enum(["UNMC", "AHPC", "UMDPC"]).default("UNMC"),
      clinician_license_number: z.string().min(3),
      supervising_facility_id: z.string().min(1),
      service_scope: z.enum(["wound_care", "vitals_monitoring", "postnatal_check", "physiotherapy", "medication_adherence"]),
      scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      scheduled_time: z.string().regex(/^\d{2}:\d{2}$/),
      address_text: z.string().min(3),
      dependant_id: z.string().optional(),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_home_nursing_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);
  if (!(await hasTable("care_home_visits"))) return c.json({ error: "Home visits require migration 0365." }, 503);

  const id = newId("care");
  const visitRef = makeRef("PB-HOME");
  await db.execute({
    sql: `INSERT INTO care_home_visits (
            id, visit_ref, patient_user_id, dependant_id, clinician_user_id, clinician_council,
            clinician_license_number, supervising_facility_id, service_scope, scheduled_date, scheduled_time,
            address_text, status, is_synthetic_sandbox
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)`,
    args: [
      id,
      visitRef,
      getUserId(c),
      body.dependant_id ?? null,
      body.clinician_user_id,
      body.clinician_council,
      body.clinician_license_number,
      body.supervising_facility_id,
      body.service_scope,
      body.scheduled_date,
      body.scheduled_time,
      body.address_text,
      body.is_synthetic_sandbox ? 1 : 0,
    ],
  });
  return c.json({ id, visit_ref: visitRef, status: "scheduled" }, 201);
});

careWave2Routes.post("/home-visits/:id/check-in", requireAuth, async (c) => {
  const id = c.req.param("id") ?? "";
  const body = z
    .object({
      lat: z.number(),
      lng: z.number(),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const gate = await isCareFeatureEnabled("care_home_nursing_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const res = await db.execute({
    sql: `UPDATE care_home_visits
          SET status = 'checked_in', checked_in_lat = ?, checked_in_lng = ?, checked_in_at = datetime('now'), updated_at = datetime('now')
          WHERE id = ? AND clinician_user_id = ? AND status = 'scheduled'`,
    args: [body.lat, body.lng, id, getUserId(c)],
  });
  if (res.rowsAffected === 0) return c.json({ error: "Scheduled home visit not found for this clinician." }, 404);
  return c.json({ id, status: "checked_in" });
});

careWave2Routes.post("/home-visits/:id/complete", requireAuth, async (c) => {
  const id = c.req.param("id") ?? "";
  const body = z.object({ is_synthetic_sandbox: z.boolean().default(false) }).parse(await c.req.json().catch(() => ({})));
  const gate = await isCareFeatureEnabled("care_home_nursing_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const res = await db.execute({
    sql: `UPDATE care_home_visits SET status = 'completed', completed_at = datetime('now'), updated_at = datetime('now')
          WHERE id = ? AND clinician_user_id = ? AND status = 'checked_in'`,
    args: [id, getUserId(c)],
  });
  if (res.rowsAffected === 0) return c.json({ error: "Checked-in home visit not found for this clinician." }, 404);
  return c.json({ id, status: "completed" });
});

// ============================================================================
// 3. CHRONIC-CARE REPEAT PRESCRIPTION REFILL PLANS (GATED OFF, ZERO AUTO-RENEW)
// ============================================================================

careWave2Routes.post("/refill-plans", requireAuth, async (c) => {
  const body = z
    .object({
      prescription_id: z.string().min(1),
      pharmacy_store_id: z.string().min(1),
      nda_license_number: z.string().min(3),
      interval_days: z.number().int().min(7).max(90).default(30),
      total_authorized_refills: z.number().int().min(1).max(6),
      is_synthetic_sandbox: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const rxGate = await isCareFeatureEnabled("care_prescriptions_enabled", { isSandbox: body.is_synthetic_sandbox });
  const pharmGate = await isCareFeatureEnabled("care_pharmacy_fulfillment_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!rxGate.allowed || !pharmGate.allowed) {
    return c.json({ error: rxGate.reason ?? pharmGate.reason }, 403);
  }
  if (!(await hasTable("care_refill_plans"))) return c.json({ error: "Refill plans require migration 0365." }, 503);

  const rxRes = await db.execute({
    sql: `SELECT patient_user_id, practitioner_id FROM care_prescriptions WHERE id = ?`,
    args: [body.prescription_id],
  });
  if (!rxRes.rows.length) return c.json({ error: "Authorized prescription not found." }, 404);

  const id = newId("care");
  const planRef = makeRef("RFL");
  const nextDate = new Date(Date.now() + body.interval_days * 86400 * 1000).toISOString().slice(0, 10);
  await db.execute({
    sql: `INSERT INTO care_refill_plans (
            id, plan_ref, prescription_id, patient_user_id, practitioner_id, pharmacy_store_id,
            nda_license_number, interval_days, total_authorized_refills, remaining_refills, next_refill_date, status, is_synthetic_sandbox
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    args: [
      id,
      planRef,
      body.prescription_id,
      rxRes.rows[0].patient_user_id,
      rxRes.rows[0].practitioner_id,
      body.pharmacy_store_id,
      body.nda_license_number,
      body.interval_days,
      body.total_authorized_refills,
      body.total_authorized_refills,
      nextDate,
      body.is_synthetic_sandbox ? 1 : 0,
    ],
  });
  return c.json({ id, plan_ref: planRef, remaining_refills: body.total_authorized_refills, next_refill_date: nextDate }, 201);
});

careWave2Routes.post("/refill-plans/:id/dispense-cycle", requireAuth, async (c) => {
  const id = c.req.param("id") ?? "";
  const body = z.object({ is_synthetic_sandbox: z.boolean().default(false) }).parse(await c.req.json().catch(() => ({})));
  const pharmGate = await isCareFeatureEnabled("care_pharmacy_fulfillment_enabled", { isSandbox: body.is_synthetic_sandbox });
  if (!pharmGate.allowed) return c.json({ error: pharmGate.reason }, 403);

  const planRes = await db.execute({ sql: `SELECT * FROM care_refill_plans WHERE id = ?`, args: [id] });
  if (!planRes.rows.length) return c.json({ error: "Refill plan not found." }, 404);
  const plan = planRes.rows[0];
  const remaining = Number(plan.remaining_refills ?? 0);
  if (remaining <= 0 || plan.status !== "active") {
    return c.json({ error: "All clinician-authorized refills are exhausted. A new clinician review is required." }, 409);
  }

  const nextRemaining = remaining - 1;
  const nextStatus = nextRemaining === 0 ? "exhausted" : "active";
  const nextDate = new Date(Date.now() + Number(plan.interval_days ?? 30) * 86400 * 1000).toISOString().slice(0, 10);

  await db.execute({
    sql: `UPDATE care_refill_plans SET remaining_refills = ?, status = ?, next_refill_date = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [nextRemaining, nextStatus, nextDate, id],
  });
  return c.json({ id, remaining_refills: nextRemaining, status: nextStatus });
});

// ============================================================================
// 4. ANONYMIZED FACILITY OPERATIONAL ANALYTICS (PHASE 1 SAFE, ZERO PII)
// ============================================================================

careWave2Routes.get("/partner/analytics/:facilityId", requireAuth, async (c) => {
  const facilityId = c.req.param("facilityId") ?? "";
  if (!(await hasFacilityAccess(getUserId(c), facilityId))) {
    return c.json({ error: "forbidden", message: "Not authorized for this facility analytics." }, 403);
  }
  if (!(await hasTable("care_appointments"))) {
    return c.json({ facility_id: facilityId, total_appointments: 0, confirmation_rate_percent: 0, no_show_rate_percent: 0, avg_delay_minutes: 0, walk_in_count: 0 });
  }

  const res = await db.execute({
    sql: `SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN status IN ('confirmed','checked_in','called','in_consultation','completed') THEN 1 ELSE 0 END) AS confirmed_or_seen,
            SUM(CASE WHEN status = 'no_show' THEN 1 ELSE 0 END) AS no_shows,
            SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
            SUM(CASE WHEN is_walk_in = 1 THEN 1 ELSE 0 END) AS walk_ins,
            AVG(CASE WHEN delay_minutes > 0 THEN delay_minutes ELSE NULL END) AS avg_delay
          FROM care_appointments WHERE facility_id = ?`,
    args: [facilityId],
  });
  const row = res.rows[0] ?? {};
  const total = Number(row.total ?? 0);
  const confirmed = Number(row.confirmed_or_seen ?? 0);
  const noShows = Number(row.no_shows ?? 0);
  return c.json({
    facility_id: facilityId,
    total_appointments: total,
    confirmation_rate_percent: total > 0 ? Math.round((confirmed / total) * 100) : 0,
    no_show_rate_percent: total > 0 ? Math.round((noShows / total) * 100) : 0,
    cancelled_count: Number(row.cancelled ?? 0),
    walk_in_count: Number(row.walk_ins ?? 0),
    avg_delay_minutes: Math.round(Number(row.avg_delay ?? 0)),
  });
});
