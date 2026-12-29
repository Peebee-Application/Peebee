import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { requireAuth, type RequestUser } from "../auth/middleware.js";
import { isCareFeatureEnabled } from "./flags.js";

/**
 * Peebee Care Wave 1 Expansion Routes (Non-Clinical Phase 1):
 * - Live Waiting-Room Queue Display (zero-PII TV/tablet mode)
 * - Smart Waitlist & Automatic Slot Recovery
 * - Verified Diagnostics, Laboratory, Imaging, Dental & Optical Directory
 * - Opt-In Preventive & Uganda UNEPI Immunization Schedule Reminders
 * - Family & Diaspora Care Wallets (financial-only receipts, zero clinical info)
 */
export const careWave1Routes = new Hono();

careWave1Routes.use("*", async (c, next) => {
  if (!c.req.path.includes("/directory/")) {
    c.header("Cache-Control", "private, no-store");
  }
  await next();
});

function todayKampala(): string {
  return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function getUserId(c: { get: (key: "user") => RequestUser | undefined }): string {
  return String(c.get("user")?.sub ?? "");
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

/**
 * Automatically offers a newly freed appointment slot to the top waiting FIFO
 * patient on the waitlist and sends them a discreet in-app/SMS notification.
 */
export async function notifyWaitlistOnSlotFreed(params: {
  practitionerId: string;
  facilityId: string;
  appointmentDate: string;
  slotStart: string;
  slotEnd: string;
}): Promise<number> {
  if (!(await hasTable("care_waitlist"))) return 0;
  const res = await db.execute({
    sql: `SELECT id, patient_user_id FROM care_waitlist
          WHERE practitioner_id = ? AND facility_id = ? AND preferred_date = ? AND status = 'waiting'
          ORDER BY created_at ASC LIMIT 1`,
    args: [params.practitionerId, params.facilityId, params.appointmentDate],
  });
  if (!res.rows.length) return 0;
  const entry = res.rows[0];
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  await db.execute({
    sql: `UPDATE care_waitlist
          SET status = 'offered', offered_slot_start = ?, offered_slot_end = ?, offered_at = datetime('now'), expires_at = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [params.slotStart, params.slotEnd, expiresAt, entry.id],
  });

  await db.execute({
    sql: `INSERT INTO care_notifications (id, recipient_user_id, channel, notification_type, title, message, discreet_ref, status)
          VALUES (?, ?, 'in_app', 'waitlist_slot_opened', 'Earlier appointment slot available', ?, ?, 'sent')`,
    args: [
      newId("care"),
      String(entry.patient_user_id),
      `A slot opened on ${params.appointmentDate} at ${params.slotStart}–${params.slotEnd}. Open Peebee Care within 15 minutes to claim it.`,
      String(entry.id),
    ],
  });
  return 1;
}

// ============================================================================
// 1. LIVE WAITING-ROOM QUEUE DISPLAY (ZERO-PII PUBLIC TV/TABLET VIEW)
// ============================================================================

careWave1Routes.get("/display/:facilityId", async (c) => {
  if (!(await hasTable("care_display_tokens"))) {
    return c.json({ error: "Queue display requires migration 0364." }, 503);
  }
  const facilityId = c.req.param("facilityId") ?? "";
  const token = (c.req.query("token") ?? "").trim();
  if (!token) return c.json({ error: "Display pairing token is required." }, 401);

  const tokRes = await db.execute({
    sql: `SELECT t.room_label, f.name AS facility_name
          FROM care_display_tokens t
          JOIN care_facilities f ON f.id = t.facility_id
          WHERE t.facility_id = ? AND t.token = ? AND t.is_active = 1
            AND (t.expires_at IS NULL OR t.expires_at >= datetime('now'))
          LIMIT 1`,
    args: [facilityId, token],
  });
  if (!tokRes.rows.length) return c.json({ error: "Invalid or revoked display token." }, 403);

  const date = c.req.query("date") ?? todayKampala();
  // STRICT PRIVACY: select ONLY anonymized ticket_number, status, priority_level, delay_minutes
  const qRes = await db.execute({
    sql: `SELECT q.ticket_number, q.status, a.priority_level, a.delay_minutes
          FROM care_queue_entries q
          JOIN care_appointments a ON a.id = q.appointment_id
          WHERE q.facility_id = ? AND q.queue_date = ? AND q.status IN ('waiting', 'called', 'attending')
          ORDER BY q.priority_rank DESC, q.checked_in_at ASC`,
    args: [facilityId, date],
  });

  const rows = qRes.rows;
  const maxDelay = rows.reduce((m, r) => Math.max(m, Number(r.delay_minutes ?? 0)), 0);
  return c.json({
    facility_id: facilityId,
    facility_name: String(tokRes.rows[0].facility_name),
    room_label: String(tokRes.rows[0].room_label),
    date,
    timezone: "Africa/Kampala",
    max_delay_minutes: maxDelay,
    now_serving: rows
      .filter((r) => r.status === "called" || r.status === "attending")
      .map((r) => ({ ticket_number: String(r.ticket_number), status: String(r.status) })),
    waiting: rows
      .filter((r) => r.status === "waiting")
      .map((r) => ({ ticket_number: String(r.ticket_number), is_priority: r.priority_level !== "routine" })),
  });
});

careWave1Routes.post("/partner/display-tokens", requireAuth, async (c) => {
  if (!(await hasTable("care_display_tokens"))) {
    return c.json({ error: "Queue display requires migration 0364." }, 503);
  }
  const body = z
    .object({
      facility_id: z.string().min(1),
      room_label: z.string().min(1).default("All Rooms"),
    })
    .parse(await c.req.json());

  if (!(await hasFacilityAccess(getUserId(c), body.facility_id))) {
    return c.json({ error: "forbidden", message: "Not authorized for this facility." }, 403);
  }
  const id = newId("care");
  const token = `${makeRef("DISP")}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
  await db.execute({
    sql: `INSERT INTO care_display_tokens (id, facility_id, token, room_label, is_active, created_by_user_id)
          VALUES (?, ?, ?, ?, 1, ?)`,
    args: [id, body.facility_id, token, body.room_label, getUserId(c)],
  });
  return c.json({ id, facility_id: body.facility_id, room_label: body.room_label, token }, 201);
});

careWave1Routes.get("/partner/display-tokens/:facilityId", requireAuth, async (c) => {
  if (!(await hasTable("care_display_tokens"))) return c.json({ tokens: [] });
  const facilityId = c.req.param("facilityId") ?? "";
  if (!(await hasFacilityAccess(getUserId(c), facilityId))) {
    return c.json({ error: "forbidden" }, 403);
  }
  const res = await db.execute({
    sql: `SELECT id, facility_id, token, room_label, is_active, created_at
          FROM care_display_tokens WHERE facility_id = ? AND is_active = 1 ORDER BY created_at DESC`,
    args: [facilityId],
  });
  return c.json({ tokens: res.rows });
});

careWave1Routes.post("/partner/display-tokens/:id/revoke", requireAuth, async (c) => {
  const id = c.req.param("id") ?? "";
  const existing = await db.execute({ sql: `SELECT facility_id FROM care_display_tokens WHERE id = ?`, args: [id] });
  if (!existing.rows.length) return c.json({ error: "Token not found" }, 404);
  if (!(await hasFacilityAccess(getUserId(c), String(existing.rows[0].facility_id)))) {
    return c.json({ error: "forbidden" }, 403);
  }
  await db.execute({ sql: `UPDATE care_display_tokens SET is_active = 0 WHERE id = ?`, args: [id] });
  return c.json({ id, revoked: true });
});

// ============================================================================
// 2. SMART WAITLIST & AUTOMATIC SLOT RECOVERY
// ============================================================================

careWave1Routes.get("/waitlist", requireAuth, async (c) => {
  if (!(await hasTable("care_waitlist"))) return c.json({ waitlist: [] });
  const res = await db.execute({
    sql: `SELECT w.*, p.full_name AS practitioner_name, f.name AS facility_name
          FROM care_waitlist w
          JOIN care_practitioners p ON p.id = w.practitioner_id
          JOIN care_facilities f ON f.id = w.facility_id
          WHERE w.patient_user_id = ?
          ORDER BY w.created_at DESC LIMIT 30`,
    args: [getUserId(c)],
  });
  return c.json({ waitlist: res.rows });
});

careWave1Routes.post("/waitlist", requireAuth, async (c) => {
  const gate = await isCareFeatureEnabled("care_appointments_enabled");
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);
  if (!(await hasTable("care_waitlist"))) return c.json({ error: "Waitlist requires migration 0364." }, 503);

  const body = z
    .object({
      practitioner_id: z.string().min(1),
      facility_id: z.string().min(1),
      affiliation_id: z.string().min(1),
      preferred_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      dependant_id: z.string().optional(),
      preferred_language: z.enum(["en", "lg", "nyn", "xog", "sw"]).default("en"),
    })
    .parse(await c.req.json());

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_waitlist (id, patient_user_id, dependant_id, practitioner_id, facility_id, affiliation_id, preferred_date, preferred_language, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'waiting')`,
    args: [id, getUserId(c), body.dependant_id ?? null, body.practitioner_id, body.facility_id, body.affiliation_id, body.preferred_date, body.preferred_language],
  });
  return c.json({ id, status: "waiting" }, 201);
});

careWave1Routes.post("/waitlist/:id/claim", requireAuth, async (c) => {
  if (!(await hasTable("care_waitlist"))) return c.json({ error: "Waitlist requires migration 0364." }, 503);
  const id = c.req.param("id") ?? "";
  const wRes = await db.execute({
    sql: `SELECT w.*, a.consultation_fee_ugx, f.name AS facility_name
          FROM care_waitlist w
          JOIN care_affiliations a ON a.id = w.affiliation_id
          JOIN care_facilities f ON f.id = w.facility_id
          WHERE w.id = ? AND w.patient_user_id = ? AND w.status = 'offered'`,
    args: [id, getUserId(c)],
  });
  if (!wRes.rows.length) return c.json({ error: "No active waitlist offer found to claim." }, 404);
  const w = wRes.rows[0];

  const conflict = await db.execute({
    sql: `SELECT id FROM care_appointments
          WHERE practitioner_id = ? AND appointment_date = ? AND slot_start = ? AND status NOT IN ('cancelled', 'no_show')`,
    args: [w.practitioner_id, w.preferred_date, w.offered_slot_start],
  });
  if (conflict.rows.length > 0) {
    await db.execute({ sql: `UPDATE care_waitlist SET status = 'expired', updated_at = datetime('now') WHERE id = ?`, args: [id] });
    return c.json({ error: "Offered slot was already claimed." }, 409);
  }

  const apptId = newId("care");
  const bookingRef = makeRef("PB-CARE");
  await db.execute({
    sql: `INSERT INTO care_appointments (
            id, booking_ref, patient_user_id, dependant_id, practitioner_id, facility_id, affiliation_id,
            appointment_date, slot_start, slot_end, status, fee_ugx, arrival_instructions
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?)`,
    args: [
      apptId,
      bookingRef,
      getUserId(c),
      w.dependant_id ?? null,
      w.practitioner_id,
      w.facility_id,
      w.affiliation_id,
      w.preferred_date,
      w.offered_slot_start,
      w.offered_slot_end,
      Number(w.consultation_fee_ugx ?? 0),
      `Waitlist slot claimed. Arrive 15 minutes before confirmed time at ${String(w.facility_name)}.`,
    ],
  });
  await db.execute({ sql: `UPDATE care_waitlist SET status = 'claimed', updated_at = datetime('now') WHERE id = ?`, args: [id] });
  return c.json({ appointment_id: apptId, booking_ref: bookingRef, status: "requested" }, 201);
});

// ============================================================================
// 3. VERIFIED DIAGNOSTICS, LAB, IMAGING, DENTAL & OPTICAL DIRECTORY
// ============================================================================

careWave1Routes.get("/directory/services", async (c) => {
  if (!(await hasTable("care_facility_services"))) return c.json({ services: [] });
  const category = (c.req.query("category") ?? "").trim();
  const district = (c.req.query("district") ?? "").trim().toLowerCase();
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const maxPrice = Number(c.req.query("max_price_ugx") ?? "0");
  const today = todayKampala();

  // STRICT PRIVACY: never select f.phone
  const res = await db.execute({
    sql: `SELECT s.id, s.facility_id, s.category, s.service_name, s.price_ugx, s.is_estimate,
                 s.prep_instructions, s.turnaround_text, s.availability_status,
                 f.name AS facility_name, f.facility_type, f.district, f.area, f.address, f.latitude, f.longitude
          FROM care_facility_services s
          JOIN care_facilities f ON f.id = s.facility_id
          WHERE f.verification_status = 'verified'
            AND (f.license_expires_at IS NULL OR f.license_expires_at >= ?)
            AND (? = '' OR s.category = ?)
          ORDER BY s.price_ugx ASC`,
    args: [today, category, category],
  });

  const services = res.rows.filter((r) => {
    if (district && !`${String(r.district ?? "")} ${String(r.area ?? "")}`.toLowerCase().includes(district)) return false;
    if (q && !`${String(r.service_name ?? "")} ${String(r.facility_name ?? "")}`.toLowerCase().includes(q)) return false;
    if (maxPrice > 0 && Number(r.price_ugx ?? 0) > maxPrice) return false;
    return true;
  });
  return c.json({ services });
});

careWave1Routes.get("/partner/facilities/:facilityId/services", requireAuth, async (c) => {
  if (!(await hasTable("care_facility_services"))) return c.json({ services: [] });
  const facilityId = c.req.param("facilityId") ?? "";
  if (!(await hasFacilityAccess(getUserId(c), facilityId))) return c.json({ error: "forbidden" }, 403);
  const res = await db.execute({
    sql: `SELECT * FROM care_facility_services WHERE facility_id = ? ORDER BY category ASC, service_name ASC`,
    args: [facilityId],
  });
  return c.json({ services: res.rows });
});

careWave1Routes.post("/partner/facilities/:facilityId/services", requireAuth, async (c) => {
  if (!(await hasTable("care_facility_services"))) return c.json({ error: "Services catalogue requires migration 0364." }, 503);
  const facilityId = c.req.param("facilityId") ?? "";
  if (!(await hasFacilityAccess(getUserId(c), facilityId))) return c.json({ error: "forbidden" }, 403);

  const body = z
    .object({
      category: z.enum(["laboratory", "imaging", "dental", "optical", "vaccination", "consultation"]),
      service_name: z.string().min(2),
      price_ugx: z.number().int().min(0),
      is_estimate: z.boolean().default(false),
      prep_instructions: z.string().default(""),
      turnaround_text: z.string().default(""),
    })
    .parse(await c.req.json());

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_facility_services (id, facility_id, category, service_name, price_ugx, is_estimate, prep_instructions, turnaround_text, availability_status, updated_by_user_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'available', ?)`,
    args: [id, facilityId, body.category, body.service_name, body.price_ugx, body.is_estimate ? 1 : 0, body.prep_instructions, body.turnaround_text, getUserId(c)],
  });
  return c.json({ id, availability_status: "available" }, 201);
});

careWave1Routes.patch("/partner/services/:id/availability", requireAuth, async (c) => {
  const id = c.req.param("id") ?? "";
  const existing = await db.execute({ sql: `SELECT facility_id FROM care_facility_services WHERE id = ?`, args: [id] });
  if (!existing.rows.length) return c.json({ error: "Service not found" }, 404);
  if (!(await hasFacilityAccess(getUserId(c), String(existing.rows[0].facility_id)))) {
    return c.json({ error: "forbidden" }, 403);
  }
  const body = z
    .object({
      availability_status: z.enum(["available", "reagents_out", "equipment_maintenance", "unavailable"]),
    })
    .parse(await c.req.json());

  await db.execute({
    sql: `UPDATE care_facility_services SET availability_status = ?, updated_by_user_id = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [body.availability_status, getUserId(c), id],
  });
  return c.json({ id, availability_status: body.availability_status });
});

// ============================================================================
// 4. OPT-IN PREVENTIVE & UGANDA UNEPI IMMUNIZATION REMINDERS
// ============================================================================

const UNEPI_MILESTONES: Array<{ weeks: number; label: string }> = [
  { weeks: 0, label: "UNEPI Birth Vaccines (BCG + Polio 0)" },
  { weeks: 6, label: "UNEPI 6 Weeks (DPT-HepB-Hib 1, Polio 1, PCV 1, Rota 1)" },
  { weeks: 10, label: "UNEPI 10 Weeks (DPT-HepB-Hib 2, Polio 2, PCV 2, Rota 2)" },
  { weeks: 14, label: "UNEPI 14 Weeks (DPT-HepB-Hib 3, Polio 3, IPV, PCV 3)" },
  { weeks: 39, label: "UNEPI 9 Months (Measles-Rubella 1, Yellow Fever)" },
  { weeks: 78, label: "UNEPI 18 Months (Measles-Rubella 2)" },
];

careWave1Routes.get("/reminders", requireAuth, async (c) => {
  if (!(await hasTable("care_reminder_schedules"))) return c.json({ reminders: [] });
  const res = await db.execute({
    sql: `SELECT * FROM care_reminder_schedules WHERE user_id = ? ORDER BY due_date ASC LIMIT 50`,
    args: [getUserId(c)],
  });
  return c.json({ reminders: res.rows });
});

careWave1Routes.post("/reminders", requireAuth, async (c) => {
  if (!(await hasTable("care_reminder_schedules"))) return c.json({ error: "Reminders require migration 0364." }, 503);
  const body = z
    .object({
      schedule_type: z.enum(["unepi_immunization", "antenatal", "routine_followup"]),
      dependant_id: z.string().optional(),
      birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      title: z.string().optional(),
      due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      preferred_language: z.enum(["en", "lg", "nyn", "xog", "sw"]).default("en"),
    })
    .parse(await c.req.json());

  const createdIds: string[] = [];
  if (body.schedule_type === "unepi_immunization" && body.birth_date) {
    const baseMs = new Date(`${body.birth_date}T09:00:00+03:00`).getTime();
    for (const m of UNEPI_MILESTONES) {
      const due = new Date(baseMs + m.weeks * 7 * 86400 * 1000).toISOString().slice(0, 10);
      const id = newId("care");
      await db.execute({
        sql: `INSERT INTO care_reminder_schedules (id, user_id, dependant_id, schedule_type, title, due_date, preferred_language, status)
              VALUES (?, ?, ?, 'unepi_immunization', ?, ?, ?, 'scheduled')`,
        args: [id, getUserId(c), body.dependant_id ?? null, m.label, due, body.preferred_language],
      });
      createdIds.push(id);
    }
    return c.json({ created_count: createdIds.length, ids: createdIds }, 201);
  }

  if (!body.title || !body.due_date) {
    return c.json({ error: "Provide title and due_date (or birth_date for UNEPI schedule)." }, 400);
  }
  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_reminder_schedules (id, user_id, dependant_id, schedule_type, title, due_date, preferred_language, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled')`,
    args: [id, getUserId(c), body.dependant_id ?? null, body.schedule_type, body.title, body.due_date, body.preferred_language],
  });
  return c.json({ created_count: 1, ids: [id] }, 201);
});

careWave1Routes.post("/reminders/:id/status", requireAuth, async (c) => {
  const id = c.req.param("id") ?? "";
  const body = z.object({ status: z.enum(["completed", "dismissed"]) }).parse(await c.req.json());
  const res = await db.execute({
    sql: `UPDATE care_reminder_schedules SET status = ? WHERE id = ? AND user_id = ?`,
    args: [body.status, id, getUserId(c)],
  });
  if (res.rowsAffected === 0) return c.json({ error: "Reminder not found" }, 404);
  return c.json({ id, status: body.status });
});

// ============================================================================
// 5. FAMILY & DIASPORA CARE WALLETS (FINANCIAL-ONLY RECEIPTS, ZERO CLINICAL INFO)
// ============================================================================

careWave1Routes.get("/family-wallets", requireAuth, async (c) => {
  if (!(await hasTable("care_family_wallets"))) return c.json({ wallets: [], ledger: [] });
  const userId = getUserId(c);
  const wRes = await db.execute({
    sql: `SELECT * FROM care_family_wallets WHERE sponsor_user_id = ? OR beneficiary_user_id = ? ORDER BY created_at DESC`,
    args: [userId, userId],
  });
  const lRes = await db.execute({
    sql: `SELECT l.id, l.wallet_id, l.entry_type, l.amount_ugx, l.facility_id, l.facility_name, l.receipt_ref, l.created_at
          FROM care_family_wallet_ledger l
          JOIN care_family_wallets w ON w.id = l.wallet_id
          WHERE w.sponsor_user_id = ? OR w.beneficiary_user_id = ?
          ORDER BY l.created_at DESC LIMIT 50`,
    args: [userId, userId],
  });
  return c.json({ wallets: wRes.rows, ledger: lRes.rows });
});

careWave1Routes.post("/family-wallets", requireAuth, async (c) => {
  if (!(await hasTable("care_family_wallets"))) return c.json({ error: "Family Care Wallets require migration 0364." }, 503);
  const body = z
    .object({
      beneficiary_label: z.string().min(2),
      beneficiary_user_id: z.string().optional(),
      dependant_id: z.string().optional(),
      monthly_limit_ugx: z.number().int().min(10000).default(500000),
    })
    .parse(await c.req.json());

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_family_wallets (id, sponsor_user_id, beneficiary_label, beneficiary_user_id, dependant_id, balance_ugx, monthly_limit_ugx, status)
          VALUES (?, ?, ?, ?, ?, 0, ?, 'active')`,
    args: [id, getUserId(c), body.beneficiary_label, body.beneficiary_user_id ?? null, body.dependant_id ?? null, body.monthly_limit_ugx],
  });
  return c.json({ id, balance_ugx: 0, status: "active" }, 201);
});

careWave1Routes.post("/family-wallets/:id/topup", requireAuth, async (c) => {
  const id = c.req.param("id") ?? "";
  const body = z.object({ amount_ugx: z.number().int().min(1000) }).parse(await c.req.json());

  const wRes = await db.execute({
    sql: `SELECT id, balance_ugx FROM care_family_wallets WHERE id = ? AND sponsor_user_id = ? AND status = 'active'`,
    args: [id, getUserId(c)],
  });
  if (!wRes.rows.length) return c.json({ error: "Active Care wallet not found for this sponsor." }, 404);

  const receiptRef = makeRef("CARE-TOPUP");
  await db.execute({
    sql: `UPDATE care_family_wallets SET balance_ugx = balance_ugx + ?, updated_at = datetime('now') WHERE id = ?`,
    args: [body.amount_ugx, id],
  });
  await db.execute({
    sql: `INSERT INTO care_family_wallet_ledger (id, wallet_id, entry_type, amount_ugx, facility_name, receipt_ref)
          VALUES (?, ?, 'topup', ?, 'Sponsor Top-Up', ?)`,
    args: [newId("care"), id, body.amount_ugx, receiptRef],
  });
  return c.json({ id, receipt_ref: receiptRef, balance_ugx: Number(wRes.rows[0].balance_ugx) + body.amount_ugx });
});

careWave1Routes.post("/family-wallets/:id/settle", requireAuth, async (c) => {
  const id = c.req.param("id") ?? "";
  const userId = getUserId(c);
  const body = z
    .object({
      facility_id: z.string().min(1),
      amount_ugx: z.number().int().min(1000),
    })
    .parse(await c.req.json());

  const facRes = await db.execute({
    sql: `SELECT id, name FROM care_facilities WHERE id = ? AND verification_status = 'verified'`,
    args: [body.facility_id],
  });
  if (!facRes.rows.length) return c.json({ error: "Verified facility not found." }, 404);

  const wRes = await db.execute({
    sql: `SELECT id, balance_ugx, sponsor_user_id FROM care_family_wallets
          WHERE id = ? AND (sponsor_user_id = ? OR beneficiary_user_id = ?) AND status = 'active'`,
    args: [id, userId, userId],
  });
  if (!wRes.rows.length) return c.json({ error: "Authorized Care wallet not found." }, 403);
  const bal = Number(wRes.rows[0].balance_ugx ?? 0);
  if (bal < body.amount_ugx) return c.json({ error: "Insufficient Care wallet balance." }, 400);

  const receiptRef = makeRef("CARE-PAY");
  const facilityName = String(facRes.rows[0].name);
  await db.execute({
    sql: `UPDATE care_family_wallets SET balance_ugx = balance_ugx - ?, updated_at = datetime('now') WHERE id = ?`,
    args: [body.amount_ugx, id],
  });
  await db.execute({
    sql: `INSERT INTO care_family_wallet_ledger (id, wallet_id, entry_type, amount_ugx, facility_id, facility_name, receipt_ref)
          VALUES (?, ?, 'facility_settlement', ?, ?, ?, ?)`,
    args: [newId("care"), id, body.amount_ugx, body.facility_id, facilityName, receiptRef],
  });

  // Financial-only receipt notification to sponsor — NEVER exposes clinical info
  await db.execute({
    sql: `INSERT INTO care_notifications (id, recipient_user_id, channel, notification_type, title, message, discreet_ref, status)
          VALUES (?, ?, 'in_app', 'family_wallet_receipt', 'Family Care payment receipt', ?, ?, 'sent')`,
    args: [
      newId("care"),
      String(wRes.rows[0].sponsor_user_id),
      `UGX ${body.amount_ugx.toLocaleString()} paid to verified facility ${facilityName}. Receipt: ${receiptRef}.`,
      receiptRef,
    ],
  });

  return c.json({ id, receipt_ref: receiptRef, facility_name: facilityName, remaining_balance_ugx: bal - body.amount_ugx });
});
