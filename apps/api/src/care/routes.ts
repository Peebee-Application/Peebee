import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { haversineKm } from "../lib/geo.js";
import { requireAuth, requireRole, type RequestUser } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import {
  DEFAULT_CARE_FEATURE_FLAGS,
  getCareFeatureFlags,
  isCareFeatureEnabled,
  type CareFeatureFlags,
} from "./flags.js";
import { inPractice } from "../db/practice-context.js";
import { seedCare } from "../practice/seed-care.js";
import { carePhase2Routes } from "./phase2-routes.js";
import { careWave1Routes, notifyWaitlistOnSlotFreed } from "./wave1-routes.js";
import { careWave2Routes } from "./wave2-routes.js";

const DEFAULT_CARE_BOOKING_POLICIES = {
  min_notice_minutes: 30,
  max_advance_days: 60,
  free_cancel_hours: 2,
  default_slot_minutes: 30,
  grace_period_days: 14,
  allow_walk_ins: true,
};

async function getCareBookingPolicies() {
  try {
    if (!(await hasTable("settings"))) return { ...DEFAULT_CARE_BOOKING_POLICIES };
    const res = await db.execute({ sql: `SELECT value FROM settings WHERE key = 'care_booking_policies' LIMIT 1`, args: [] });
    if (!res.rows.length || !res.rows[0]?.value) return { ...DEFAULT_CARE_BOOKING_POLICIES };
    return { ...DEFAULT_CARE_BOOKING_POLICIES, ...(JSON.parse(String(res.rows[0].value)) as Partial<typeof DEFAULT_CARE_BOOKING_POLICIES>) };
  } catch {
    return { ...DEFAULT_CARE_BOOKING_POLICIES };
  }
}

export const careRoutes = new Hono();

let carePracticeSeeded = false;
careRoutes.use("*", async (c, next) => {
  if (!c.req.path.includes("/directory/")) {
    c.header("Cache-Control", "private, no-store");
  }
  if (inPractice() && !carePracticeSeeded) {
    try {
      await seedCare();
      carePracticeSeeded = true;
    } catch {
      // Non-fatal if migrations are pending
    }
  }
  await next();
});

function todayKampala(): string {
  return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function getUserId(c: { get: (key: "user") => RequestUser | undefined }): string {
  const u = c.get("user");
  return String(u?.sub ?? "");
}

function getAdminActor(c: { get: (key: "user") => RequestUser | undefined }) {
  const u = c.get("user");
  return {
    sub: String(u?.sub ?? ""),
    name: String(u?.name ?? "Admin"),
    adminRole: (u?.adminRole ?? "super_admin") as NonNullable<RequestUser["adminRole"]>,
  };
}

function makeRef(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

async function notifyUser(params: {
  recipientUserId: string;
  appointmentId?: string | null;
  channel?: "in_app" | "sms" | "ussd";
  notificationType: string;
  title: string;
  message: string;
  discreetRef?: string | null;
}) {
  await db.execute({
    sql: `INSERT INTO care_notifications (id, recipient_user_id, appointment_id, channel, notification_type, title, message, discreet_ref, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sent')`,
    args: [
      newId("care"),
      params.recipientUserId,
      params.appointmentId ?? null,
      params.channel ?? "in_app",
      params.notificationType,
      params.title,
      params.message,
      params.discreetRef ?? null,
    ],
  });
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

async function hasAppointmentPartnerAccess(userId: string, appointmentId: string): Promise<boolean> {
  const res = await db.execute({
    sql: `SELECT 1 FROM care_appointments a
          LEFT JOIN care_facilities f ON f.id = a.facility_id
          LEFT JOIN care_facility_staff s ON s.facility_id = a.facility_id AND s.user_id = ? AND s.status = 'active'
          LEFT JOIN care_practitioners p ON p.id = a.practitioner_id
          WHERE a.id = ? AND (f.owner_user_id = ? OR s.user_id IS NOT NULL OR p.user_id = ?)
          LIMIT 1`,
    args: [userId, appointmentId, userId, userId],
  });
  return res.rows.length > 0;
}

// ============================================================================
// PUBLIC / DIRECTORY (Phase 1)
// ============================================================================

function parseCoord(raw: string | undefined): number | null {
  if (raw == null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function inferProfession(row: Record<string, unknown>): string {
  const explicit = String(row.profession ?? "").trim().toLowerCase();
  if (explicit) return explicit;
  const body = String(row.licensing_body ?? "").toUpperCase();
  const hay = `${String(row.full_name ?? "")} ${String(row.qualifications ?? "")} ${String(row.specialties_json ?? "")}`.toLowerCase();
  if (hay.includes("midwif") || hay.includes("midwife")) return "midwife";
  if (body === "UNMC" || hay.includes("nurse") || hay.includes("nursing") || hay.includes("bsn") || hay.includes("rn")) return "nurse";
  if (hay.includes("clinical officer")) return "clinical_officer";
  return "doctor";
}

careRoutes.get("/directory/practitioners", async (c) => {
  if (!(await hasTable("care_practitioners"))) {
    return c.json({ practitioners: [], located: false });
  }
  const q = (c.req.query("q") ?? "").trim().slice(0, 80).toLowerCase();
  const professionFilter = (c.req.query("profession") ?? "").trim().toLowerCase();
  const specialty = (c.req.query("specialty") ?? "").trim().toLowerCase();
  const district = (c.req.query("district") ?? "").trim().toLowerCase();
  const language = (c.req.query("language") ?? "").trim().toLowerCase();
  const facilityType = (c.req.query("facility_type") ?? "").trim();
  const maxFee = Number(c.req.query("max_fee_ugx") ?? "0");
  const lat = parseCoord(c.req.query("lat"));
  const lng = parseCoord(c.req.query("lng"));
  const located = lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const radiusKmRaw = parseCoord(c.req.query("radius_km"));
  const radiusKm = radiusKmRaw != null && radiusKmRaw > 0 ? Math.min(200, Math.max(0.5, radiusKmRaw)) : null;
  const requestedSort = (c.req.query("sort") ?? "").trim().toLowerCase();
  const sort = requestedSort || (located ? "nearest" : "name_asc");
  const today = todayKampala();
  const hasProfessionCol = await hasColumn("care_practitioners", "profession");

  const res = await db.execute({
    sql: `SELECT
            p.id AS practitioner_id, p.full_name, p.photo_url, p.registration_number, p.licensing_body,
            p.qualifications, p.specialties_json, p.languages_json, p.practitioner_type, p.bio,
            ${hasProfessionCol ? "p.profession," : "'doctor' AS profession,"}
            p.created_at AS practitioner_created_at,
            a.id AS affiliation_id, a.affiliation_type, a.consultation_fee_ugx, a.is_facility_estimate,
            a.accepted_payment_methods_json,
            f.id AS facility_id, f.name AS facility_name, f.facility_type, f.district, f.area, f.address,
            f.latitude, f.longitude, f.accessibility_notes
          FROM care_practitioners p
          JOIN care_affiliations a ON a.practitioner_id = p.id AND a.status = 'active'
          JOIN care_facilities f ON f.id = a.facility_id
          WHERE p.verification_status = 'verified'
            AND f.verification_status = 'verified'
            AND (p.license_expires_at IS NULL OR p.license_expires_at >= ?)
            AND (f.license_expires_at IS NULL OR f.license_expires_at >= ?)
          ORDER BY p.full_name ASC`,
    args: [today, today],
  });

  const enriched = res.rows
    .map((r): Record<string, unknown> & { profession: string; distance_km: number | null } => {
      const row = r as Record<string, unknown>;
      const resolvedProfession = hasProfessionCol && row.profession ? String(row.profession).toLowerCase() : inferProfession(row);
      let distanceKm: number | null = null;
      if (located && typeof row.latitude === "number" && typeof row.longitude === "number") {
        distanceKm = Math.round(haversineKm(lat!, lng!, row.latitude, row.longitude) * 10) / 10;
      }
      return {
        ...row,
        profession: resolvedProfession,
        distance_km: distanceKm,
      };
    })
    .filter((r) => {
      if (professionFilter && professionFilter !== "all") {
        const prof = String(r.profession ?? "doctor").toLowerCase();
        if (professionFilter === "doctor") {
          if (prof !== "doctor" && prof !== "specialist") return false;
        } else if (prof !== professionFilter) {
          return false;
        }
      }
      if (q) {
        const hay = [
          r.full_name,
          r.profession,
          r.qualifications,
          r.specialties_json,
          r.bio,
          r.facility_name,
          r.district,
          r.area,
          r.address,
        ]
          .map((v) => String(v ?? ""))
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (specialty) {
        const specs = String(r.specialties_json ?? "[]").toLowerCase();
        if (!specs.includes(specialty)) return false;
      }
      if (district) {
        const d = `${String(r.district ?? "")} ${String(r.area ?? "")} ${String(r.address ?? "")}`.toLowerCase();
        if (!d.includes(district)) return false;
      }
      if (language) {
        const langs = String(r.languages_json ?? "[]").toLowerCase();
        if (!langs.includes(language)) return false;
      }
      if (facilityType && String(r.facility_type) !== facilityType) return false;
      if (maxFee > 0 && Number(r.consultation_fee_ugx ?? 0) > maxFee) return false;
      if (located && radiusKm != null) {
        if (r.distance_km == null || r.distance_km > radiusKm) return false;
      }
      return true;
    });

  enriched.sort((a, b) => {
    if (sort === "nearest" && located) {
      const da = a.distance_km ?? Infinity;
      const dbDist = b.distance_km ?? Infinity;
      if (da !== dbDist) return da - dbDist;
    } else if (sort === "fee_asc") {
      const diff = Number(a.consultation_fee_ugx ?? 0) - Number(b.consultation_fee_ugx ?? 0);
      if (diff !== 0) return diff;
    } else if (sort === "fee_desc") {
      const diff = Number(b.consultation_fee_ugx ?? 0) - Number(a.consultation_fee_ugx ?? 0);
      if (diff !== 0) return diff;
    } else if (sort === "newest") {
      const ca = String(a.practitioner_created_at ?? "");
      const cb = String(b.practitioner_created_at ?? "");
      if (ca !== cb) return cb.localeCompare(ca);
    }
    return String(a.full_name ?? "").localeCompare(String(b.full_name ?? ""));
  });

  return c.json({ practitioners: enriched, located, sort, radius_km: radiusKm });
});

careRoutes.get("/directory/facilities", async (c) => {
  if (!(await hasTable("care_facilities"))) {
    return c.json({ facilities: [], located: false });
  }
  const q = (c.req.query("q") ?? "").trim().slice(0, 80).toLowerCase();
  const lat = parseCoord(c.req.query("lat"));
  const lng = parseCoord(c.req.query("lng"));
  const located = lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const radiusKmRaw = parseCoord(c.req.query("radius_km"));
  const radiusKm = radiusKmRaw != null && radiusKmRaw > 0 ? Math.min(200, Math.max(0.5, radiusKmRaw)) : null;
  const sort = (c.req.query("sort") ?? "").trim().toLowerCase() || (located ? "nearest" : "name_asc");
  const today = todayKampala();
  const res = await db.execute({
    sql: `SELECT id, name, facility_type, district, area, address, latitude, longitude, operating_hours_json, service_categories_json, accessibility_notes
          FROM care_facilities
          WHERE verification_status = 'verified'
            AND (license_expires_at IS NULL OR license_expires_at >= ?)
          ORDER BY name ASC`,
    args: [today],
  });
  const facilities = res.rows
    .map((r): Record<string, unknown> & { distance_km: number | null } => {
      const row = r as Record<string, unknown>;
      let distanceKm: number | null = null;
      if (located && typeof row.latitude === "number" && typeof row.longitude === "number") {
        distanceKm = Math.round(haversineKm(lat!, lng!, row.latitude, row.longitude) * 10) / 10;
      }
      return { ...row, distance_km: distanceKm };
    })
    .filter((r) => {
      if (q) {
        const hay = `${String(r.name ?? "")} ${String(r.district ?? "")} ${String(r.area ?? "")} ${String(r.address ?? "")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (located && radiusKm != null) {
        if (r.distance_km == null || r.distance_km > radiusKm) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sort === "nearest" && located) {
        const diff = (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity);
        if (diff !== 0) return diff;
      }
      return String(a.name ?? "").localeCompare(String(b.name ?? ""));
    });
  return c.json({ facilities, located, sort, radius_km: radiusKm });
});

careRoutes.get("/directory/practitioners/:id/slots", async (c) => {
  if (!(await hasTable("care_schedules"))) {
    return c.json({ slots: [] });
  }
  const practitionerId = c.req.param("id");
  const facilityId = c.req.query("facility_id") ?? "";
  const date = c.req.query("date") ?? todayKampala();

  const dayOfWeek = new Date(`${date}T12:00:00+03:00`).getDay();

  // Check leave/holiday exceptions
  const excRes = await db.execute({
    sql: `SELECT exception_type FROM care_schedule_exceptions
          WHERE practitioner_id = ? AND exception_date = ? AND (facility_id IS NULL OR facility_id = ?)`,
    args: [practitionerId, date, facilityId],
  });
  if (excRes.rows.some((r) => r.exception_type === "leave" || r.exception_type === "holiday")) {
    return c.json({ date, timezone: "Africa/Kampala", slots: [], unavailable_reason: "Practitioner on leave or holiday" });
  }

  const schedRes = await db.execute({
    sql: `SELECT start_time, end_time, slot_duration_minutes, break_start, break_end, max_patients_per_slot
          FROM care_schedules
          WHERE practitioner_id = ? AND (? = '' OR facility_id = ?) AND day_of_week = ? AND is_active = 1`,
    args: [practitionerId, facilityId, facilityId, dayOfWeek],
  });

  const bookedRes = await db.execute({
    sql: `SELECT slot_start, COUNT(*) AS cnt
          FROM care_appointments
          WHERE practitioner_id = ? AND appointment_date = ? AND status NOT IN ('cancelled', 'no_show')
          GROUP BY slot_start`,
    args: [practitionerId, date],
  });
  const bookedMap = new Map<string, number>();
  for (const r of bookedRes.rows) {
    bookedMap.set(String(r.slot_start), Number(r.cnt ?? 0));
  }

  const toMins = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return (h ?? 0) * 60 + (m ?? 0);
  };
  const toHHMM = (mins: number) =>
    `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

  const slots: Array<{ slot_start: string; slot_end: string; available: number }> = [];
  for (const s of schedRes.rows) {
    const start = toMins(String(s.start_time));
    const end = toMins(String(s.end_time));
    const dur = Math.max(10, Number(s.slot_duration_minutes ?? 30));
    const maxCap = Math.max(1, Number(s.max_patients_per_slot ?? 1));
    const bStart = s.break_start ? toMins(String(s.break_start)) : -1;
    const bEnd = s.break_end ? toMins(String(s.break_end)) : -1;

    for (let t = start; t + dur <= end; t += dur) {
      if (bStart >= 0 && t >= bStart && t < bEnd) continue;
      const slotStart = toHHMM(t);
      const slotEnd = toHHMM(t + dur);
      const used = bookedMap.get(slotStart) ?? 0;
      const remaining = Math.max(0, maxCap - used);
      if (remaining > 0) {
        slots.push({ slot_start: slotStart, slot_end: slotEnd, available: remaining });
      }
    }
  }

  return c.json({ date, timezone: "Africa/Kampala", slots });
});

// ============================================================================
// CUSTOMER: DEPENDANTS, BOOKINGS, QUEUE CHECK-IN, NOTIFICATIONS
// ============================================================================

careRoutes.use("/dependants*", requireAuth);
careRoutes.use("/appointments*", requireAuth);
careRoutes.use("/notifications*", requireAuth);

careRoutes.get("/dependants", async (c) => {
  const res = await db.execute({
    sql: `SELECT id, full_name, relationship, date_of_birth, gender, consent_confirmed, created_at
          FROM care_dependants WHERE guardian_user_id = ? ORDER BY created_at DESC`,
    args: [getUserId(c)],
  });
  return c.json({ dependants: res.rows });
});

careRoutes.post("/dependants", async (c) => {
  const body = z
    .object({
      full_name: z.string().min(2),
      relationship: z.string().min(2).default("child"),
      date_of_birth: z.string().optional(),
      gender: z.string().optional(),
      consent_confirmed: z.boolean().default(true),
    })
    .parse(await c.req.json());

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_dependants (id, guardian_user_id, full_name, relationship, date_of_birth, gender, consent_confirmed)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [id, getUserId(c), body.full_name, body.relationship, body.date_of_birth ?? null, body.gender ?? null, body.consent_confirmed ? 1 : 0],
  });
  return c.json({ id, full_name: body.full_name }, 201);
});

careRoutes.get("/appointments", async (c) => {
  const res = await db.execute({
    sql: `SELECT a.*, p.full_name AS practitioner_name, f.name AS facility_name, f.district, f.area,
                 q.ticket_number, q.status AS queue_status
          FROM care_appointments a
          JOIN care_practitioners p ON p.id = a.practitioner_id
          JOIN care_facilities f ON f.id = a.facility_id
          LEFT JOIN care_queue_entries q ON q.appointment_id = a.id
          WHERE a.patient_user_id = ?
          ORDER BY a.appointment_date DESC, a.slot_start DESC`,
    args: [getUserId(c)],
  });
  return c.json({ appointments: res.rows });
});

careRoutes.post("/appointments", async (c) => {
  const gate = await isCareFeatureEnabled("care_appointments_enabled");
  if (!gate.allowed) return c.json({ error: gate.reason }, 403);

  const body = z
    .object({
      practitioner_id: z.string().min(1),
      facility_id: z.string().min(1),
      affiliation_id: z.string().min(1),
      appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      slot_start: z.string().regex(/^\d{2}:\d{2}$/),
      slot_end: z.string().regex(/^\d{2}:\d{2}$/),
      dependant_id: z.string().optional(),
    })
    .parse(await c.req.json());

  // Verify affiliation, practitioner & facility are verified and active
  const affRes = await db.execute({
    sql: `SELECT a.id, a.consultation_fee_ugx, p.verification_status AS p_status, f.verification_status AS f_status, f.name AS facility_name
          FROM care_affiliations a
          JOIN care_practitioners p ON p.id = a.practitioner_id
          JOIN care_facilities f ON f.id = a.facility_id
          WHERE a.id = ? AND a.practitioner_id = ? AND a.facility_id = ? AND a.status = 'active'`,
    args: [body.affiliation_id, body.practitioner_id, body.facility_id],
  });
  if (!affRes.rows.length) {
    return c.json({ error: "Active verified affiliation not found for this practitioner and facility." }, 400);
  }
  const aff = affRes.rows[0];
  if (aff.p_status !== "verified" || aff.f_status !== "verified") {
    return c.json({ error: "Practitioner or facility is not currently verified for bookings." }, 403);
  }

  // Prevent double booking for the same slot
  const conflictRes = await db.execute({
    sql: `SELECT id FROM care_appointments
          WHERE practitioner_id = ? AND appointment_date = ? AND slot_start = ? AND status NOT IN ('cancelled', 'no_show')`,
    args: [body.practitioner_id, body.appointment_date, body.slot_start],
  });
  if (conflictRes.rows.length > 0) {
    return c.json({ error: "Selected slot is no longer available." }, 409);
  }

  const id = newId("care");
  const bookingRef = makeRef("PB-CARE");
  await db.execute({
    sql: `INSERT INTO care_appointments (
            id, booking_ref, patient_user_id, dependant_id, practitioner_id, facility_id, affiliation_id,
            appointment_date, slot_start, slot_end, status, fee_ugx, arrival_instructions
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?)`,
    args: [
      id,
      bookingRef,
      getUserId(c),
      body.dependant_id ?? null,
      body.practitioner_id,
      body.facility_id,
      body.affiliation_id,
      body.appointment_date,
      body.slot_start,
      body.slot_end,
      Number(aff.consultation_fee_ugx ?? 0),
      `Please arrive 15 minutes before your confirmed time at ${String(aff.facility_name)}.`,
    ],
  });

  await notifyUser({
    recipientUserId: getUserId(c),
    appointmentId: id,
    notificationType: "appointment_requested",
    title: "Appointment request received",
    message: `Request ${bookingRef} submitted for ${body.appointment_date} at ${body.slot_start}. Awaiting facility confirmation.`,
    discreetRef: bookingRef,
  });

  return c.json({ id, booking_ref: bookingRef, status: "requested" }, 201);
});

careRoutes.post("/appointments/:id/reschedule", async (c) => {
  const id = c.req.param("id");
  const body = z
    .object({
      appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      slot_start: z.string().regex(/^\d{2}:\d{2}$/),
      slot_end: z.string().regex(/^\d{2}:\d{2}$/),
    })
    .parse(await c.req.json());

  const existing = await db.execute({
    sql: `SELECT practitioner_id FROM care_appointments WHERE id = ? AND patient_user_id = ? AND status IN ('requested', 'confirmed', 'rescheduled')`,
    args: [id, getUserId(c)],
  });
  if (!existing.rows.length) return c.json({ error: "Appointment cannot be rescheduled" }, 400);

  const conflict = await db.execute({
    sql: `SELECT id FROM care_appointments
          WHERE practitioner_id = ? AND appointment_date = ? AND slot_start = ? AND id != ? AND status NOT IN ('cancelled', 'no_show')`,
    args: [existing.rows[0].practitioner_id, body.appointment_date, body.slot_start, id],
  });
  if (conflict.rows.length > 0) {
    return c.json({ error: "Requested reschedule slot is already taken." }, 409);
  }

  await db.execute({
    sql: `UPDATE care_appointments
          SET appointment_date = ?, slot_start = ?, slot_end = ?, status = 'rescheduled', updated_at = datetime('now')
          WHERE id = ? AND patient_user_id = ?`,
    args: [body.appointment_date, body.slot_start, body.slot_end, id, getUserId(c)],
  });
  return c.json({ id, status: "rescheduled" });
});

careRoutes.post("/appointments/:id/cancel", async (c) => {
  const id = c.req.param("id");
  const body = z.object({ reason: z.string().default("") }).parse(await c.req.json().catch(() => ({})));

  const prev = await db.execute({
    sql: `SELECT practitioner_id, facility_id, appointment_date, slot_start, slot_end FROM care_appointments
          WHERE id = ? AND patient_user_id = ? AND status IN ('requested', 'confirmed', 'rescheduled')`,
    args: [id, getUserId(c)],
  });
  if (!prev.rows.length) return c.json({ error: "Appointment cannot be cancelled" }, 400);

  await db.execute({
    sql: `UPDATE care_appointments
          SET status = 'cancelled', cancellation_reason = ?, cancelled_by_role = 'patient', updated_at = datetime('now')
          WHERE id = ? AND patient_user_id = ?`,
    args: [body.reason, id, getUserId(c)],
  });
  const freed = prev.rows[0];
  await notifyWaitlistOnSlotFreed({
    practitionerId: String(freed.practitioner_id),
    facilityId: String(freed.facility_id),
    appointmentDate: String(freed.appointment_date),
    slotStart: String(freed.slot_start),
    slotEnd: String(freed.slot_end),
  });
  return c.json({ id, status: "cancelled" });
});

careRoutes.post("/appointments/:id/check-in", async (c) => {
  const id = c.req.param("id");

  const apptRes = await db.execute({
    sql: `SELECT id, facility_id, practitioner_id, appointment_date, status
          FROM care_appointments WHERE id = ? AND patient_user_id = ?`,
    args: [id, getUserId(c)],
  });
  if (!apptRes.rows.length) return c.json({ error: "Appointment not found" }, 404);
  const appt = apptRes.rows[0];
  if (appt.status !== "confirmed" && appt.status !== "rescheduled") {
    return c.json({ error: "Only confirmed appointments can check in" }, 400);
  }

  const countRes = await db.execute({
    sql: `SELECT COUNT(*) AS cnt FROM care_queue_entries WHERE facility_id = ? AND queue_date = ?`,
    args: [appt.facility_id, appt.appointment_date],
  });
  const nextNum = Number(countRes.rows[0]?.cnt ?? 0) + 1;
  const ticketNumber = `A${String(nextNum).padStart(2, "0")}`;

  await db.execute({
    sql: `INSERT OR IGNORE INTO care_queue_entries (id, appointment_id, facility_id, practitioner_id, queue_date, ticket_number, status)
          VALUES (?, ?, ?, ?, ?, ?, 'waiting')`,
    args: [newId("care"), id, appt.facility_id, appt.practitioner_id, appt.appointment_date, ticketNumber],
  });
  await db.execute({
    sql: `UPDATE care_appointments SET status = 'checked_in', updated_at = datetime('now') WHERE id = ?`,
    args: [id],
  });

  return c.json({ appointment_id: id, status: "checked_in", ticket_number: ticketNumber });
});

careRoutes.get("/notifications", async (c) => {
  const res = await db.execute({
    sql: `SELECT id, appointment_id, channel, notification_type, title, message, discreet_ref, status, created_at
          FROM care_notifications WHERE recipient_user_id = ? ORDER BY created_at DESC LIMIT 50`,
    args: [getUserId(c)],
  });
  return c.json({ notifications: res.rows });
});

careRoutes.post("/incidents", requireAuth, async (c) => {
  const body = z
    .object({
      entity_type: z.string().min(2),
      entity_id: z.string().min(1),
      category: z.string().min(2),
      description: z.string().min(5),
    })
    .parse(await c.req.json());

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_incidents (id, reporter_user_id, entity_type, entity_id, category, description, status)
          VALUES (?, ?, ?, ?, ?, ?, 'open')`,
    args: [id, getUserId(c), body.entity_type, body.entity_id, body.category, body.description],
  });
  return c.json({ id, status: "open" }, 201);
});

// ============================================================================
// PARTNER: ONBOARDING, SCHEDULING, QUEUE DESK, SUBSCRIPTIONS
// ============================================================================

careRoutes.use("/partner/*", requireAuth);

careRoutes.get("/partner/workspace", async (c) => {
  if (!(await hasTable("care_facilities"))) {
    return c.json({ facilities: [], practitioner: null, affiliations: [] });
  }
  const userId = getUserId(c);
  const facRes = await db.execute({
    sql: `SELECT DISTINCT f.* FROM care_facilities f
          LEFT JOIN care_facility_staff s ON s.facility_id = f.id AND s.user_id = ? AND s.status = 'active'
          WHERE f.owner_user_id = ? OR s.user_id IS NOT NULL
          ORDER BY f.created_at DESC`,
    args: [userId, userId],
  });
  const pracRes = await db.execute({
    sql: `SELECT * FROM care_practitioners WHERE user_id = ? LIMIT 1`,
    args: [userId],
  });
  const practitioner = pracRes.rows[0] ?? null;
  const affRes = await db.execute({
    sql: `SELECT a.*, p.full_name AS practitioner_name, f.name AS facility_name
          FROM care_affiliations a
          JOIN care_practitioners p ON p.id = a.practitioner_id
          JOIN care_facilities f ON f.id = a.facility_id
          LEFT JOIN care_facility_staff s ON s.facility_id = f.id AND s.user_id = ? AND s.status = 'active'
          WHERE p.user_id = ? OR f.owner_user_id = ? OR s.user_id IS NOT NULL
          ORDER BY a.created_at DESC`,
    args: [userId, userId, userId],
  });
  return c.json({ facilities: facRes.rows, practitioner, affiliations: affRes.rows });
});

careRoutes.post("/partner/facilities", async (c) => {
  const body = z
    .object({
      name: z.string().min(2),
      facility_type: z.enum(["hospital", "clinic", "consulting_room"]),
      license_number: z.string().min(2),
      licensing_body: z.string().default("UMDPC"),
      license_expires_at: z.string().optional(),
      district: z.string().default("Kampala"),
      area: z.string().default(""),
      address: z.string().default(""),
      phone: z.string().default(""),
    })
    .parse(await c.req.json());

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_facilities (
            id, owner_user_id, name, facility_type, license_number, licensing_body, license_expires_at,
            district, area, address, phone, verification_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    args: [
      id,
      getUserId(c),
      body.name,
      body.facility_type,
      body.license_number,
      body.licensing_body,
      body.license_expires_at ?? null,
      body.district,
      body.area,
      body.address,
      body.phone,
    ],
  });
  await db.execute({
    sql: `INSERT INTO care_facility_staff (id, facility_id, user_id, role, status) VALUES (?, ?, ?, 'facility_admin', 'active')`,
    args: [newId("care"), id, getUserId(c)],
  });
  return c.json({ id, verification_status: "pending" }, 201);
});

careRoutes.post("/partner/practitioners", async (c) => {
  const body = z
    .object({
      full_name: z.string().min(2),
      registration_number: z.string().min(2),
      licensing_body: z.string().default("UMDPC"),
      license_expires_at: z.string().optional(),
      qualifications: z.string().default(""),
      specialties: z.array(z.string()).default(["General Practice"]),
      languages: z.array(z.string()).default(["English"]),
      practitioner_type: z.enum(["hospital_doctor", "visiting_doctor", "independent"]).default("independent"),
      profession: z.enum(["doctor", "nurse", "midwife", "clinical_officer", "specialist"]).optional(),
    })
    .parse(await c.req.json());

  const id = newId("care");
  const resolvedProfession = body.profession ?? (body.licensing_body.toUpperCase() === "UNMC" ? "nurse" : "doctor");
  const hasProfessionCol = await hasColumn("care_practitioners", "profession");
  await db.execute(
    hasProfessionCol
      ? {
          sql: `INSERT INTO care_practitioners (
                  id, user_id, full_name, registration_number, licensing_body, license_expires_at,
                  qualifications, specialties_json, languages_json, practitioner_type, profession, verification_status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
          args: [
            id,
            getUserId(c),
            body.full_name,
            body.registration_number,
            body.licensing_body,
            body.license_expires_at ?? null,
            body.qualifications,
            JSON.stringify(body.specialties),
            JSON.stringify(body.languages),
            body.practitioner_type,
            resolvedProfession,
          ],
        }
      : {
          sql: `INSERT INTO care_practitioners (
                  id, user_id, full_name, registration_number, licensing_body, license_expires_at,
                  qualifications, specialties_json, languages_json, practitioner_type, verification_status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
          args: [
            id,
            getUserId(c),
            body.full_name,
            body.registration_number,
            body.licensing_body,
            body.license_expires_at ?? null,
            body.qualifications,
            JSON.stringify(body.specialties),
            JSON.stringify(body.languages),
            body.practitioner_type,
          ],
        },
  );
  return c.json({ id, profession: resolvedProfession, verification_status: "pending" }, 201);
});

careRoutes.post("/partner/affiliations", async (c) => {
  const body = z
    .object({
      practitioner_id: z.string().min(1),
      facility_id: z.string().min(1),
      affiliation_type: z.enum(["staff", "visiting", "independent_room"]).default("staff"),
      consultation_fee_ugx: z.number().int().min(0).default(0),
      is_facility_estimate: z.boolean().default(false),
    })
    .parse(await c.req.json());

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_affiliations (
            id, practitioner_id, facility_id, affiliation_type, consultation_fee_ugx, is_facility_estimate, status
          ) VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
    args: [id, body.practitioner_id, body.facility_id, body.affiliation_type, body.consultation_fee_ugx, body.is_facility_estimate ? 1 : 0],
  });
  return c.json({ id, status: "pending" }, 201);
});

careRoutes.post("/partner/schedules", async (c) => {
  const body = z
    .object({
      affiliation_id: z.string().min(1),
      practitioner_id: z.string().min(1),
      facility_id: z.string().min(1),
      day_of_week: z.number().int().min(0).max(6),
      start_time: z.string().regex(/^\d{2}:\d{2}$/),
      end_time: z.string().regex(/^\d{2}:\d{2}$/),
      slot_duration_minutes: z.number().int().min(10).max(120).default(30),
      max_patients_per_slot: z.number().int().min(1).max(20).default(1),
    })
    .parse(await c.req.json());

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_schedules (id, affiliation_id, practitioner_id, facility_id, day_of_week, start_time, end_time, slot_duration_minutes, max_patients_per_slot)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, body.affiliation_id, body.practitioner_id, body.facility_id, body.day_of_week, body.start_time, body.end_time, body.slot_duration_minutes, body.max_patients_per_slot],
  });
  return c.json({ id }, 201);
});

careRoutes.post("/partner/exceptions", async (c) => {
  const body = z
    .object({
      practitioner_id: z.string().min(1),
      facility_id: z.string().optional(),
      exception_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      exception_type: z.enum(["leave", "holiday", "override"]),
      reason: z.string().default(""),
    })
    .parse(await c.req.json());

  const id = newId("care");
  await db.execute({
    sql: `INSERT INTO care_schedule_exceptions (id, practitioner_id, facility_id, exception_date, exception_type, reason)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [id, body.practitioner_id, body.facility_id ?? null, body.exception_date, body.exception_type, body.reason],
  });

  // Notify affected patients on leave/holiday before they travel
  let affectedCount = 0;
  if (body.exception_type === "leave" || body.exception_type === "holiday") {
    const affected = await db.execute({
      sql: `SELECT id, booking_ref, patient_user_id FROM care_appointments
            WHERE practitioner_id = ? AND appointment_date = ? AND status IN ('requested', 'confirmed', 'rescheduled')`,
      args: [body.practitioner_id, body.exception_date],
    });
    affectedCount = affected.rows.length;
    for (const appt of affected.rows) {
      await notifyUser({
        recipientUserId: String(appt.patient_user_id),
        appointmentId: String(appt.id),
        notificationType: "practitioner_unavailable",
        title: "Doctor availability update",
        message: `Your appointment ${String(appt.booking_ref)} on ${body.exception_date} is affected by practitioner absence${body.reason ? ` (${body.reason})` : ""}. Please reschedule before travelling.`,
        discreetRef: String(appt.booking_ref),
      });
    }
  }
  return c.json({ id, affected_appointments: affectedCount }, 201);
});

careRoutes.get("/partner/appointments", async (c) => {
  const userId = getUserId(c);
  const facilityId = c.req.query("facility_id") ?? "";
  const date = c.req.query("date") ?? "";
  const status = c.req.query("status") ?? "";

  const res = await db.execute({
    sql: `SELECT DISTINCT a.*, p.full_name AS practitioner_name, f.name AS facility_name,
                 u.name AS patient_name, d.full_name AS dependant_name,
                 q.ticket_number, q.status AS queue_status
          FROM care_appointments a
          JOIN care_practitioners p ON p.id = a.practitioner_id
          JOIN care_facilities f ON f.id = a.facility_id
          LEFT JOIN users u ON u.id = a.patient_user_id
          LEFT JOIN care_dependants d ON d.id = a.dependant_id
          LEFT JOIN care_facility_staff s ON s.facility_id = a.facility_id AND s.user_id = ? AND s.status = 'active'
          LEFT JOIN care_queue_entries q ON q.appointment_id = a.id
          WHERE (f.owner_user_id = ? OR s.user_id IS NOT NULL OR p.user_id = ?)
            AND (? = '' OR a.facility_id = ?)
            AND (? = '' OR a.appointment_date = ?)
            AND (? = '' OR a.status = ?)
          ORDER BY a.appointment_date ASC, a.slot_start ASC
          LIMIT 100`,
    args: [userId, userId, userId, facilityId, facilityId, date, date, status, status],
  });
  return c.json({ appointments: res.rows });
});

careRoutes.post("/partner/appointments/:id/confirm", async (c) => {
  const id = c.req.param("id");
  if (!(await hasAppointmentPartnerAccess(getUserId(c), id))) {
    return c.json({ error: "forbidden", message: "Not authorized for this facility or practitioner." }, 403);
  }
  const apptRes = await db.execute({
    sql: `SELECT id, booking_ref, patient_user_id, appointment_date, slot_start FROM care_appointments WHERE id = ?`,
    args: [id],
  });
  if (!apptRes.rows.length) return c.json({ error: "Appointment not found" }, 404);
  const appt = apptRes.rows[0];

  await db.execute({
    sql: `UPDATE care_appointments SET status = 'confirmed', confirmed_by_user_id = ?, confirmed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
    args: [getUserId(c), id],
  });
  await notifyUser({
    recipientUserId: String(appt.patient_user_id),
    appointmentId: id,
    notificationType: "appointment_confirmed",
    title: "Appointment confirmed",
    message: `Your appointment ${String(appt.booking_ref)} on ${String(appt.appointment_date)} at ${String(appt.slot_start)} is confirmed.`,
    discreetRef: String(appt.booking_ref),
  });
  return c.json({ id, status: "confirmed" });
});

careRoutes.post("/partner/appointments/:id/decline", async (c) => {
  const id = c.req.param("id");
  if (!(await hasAppointmentPartnerAccess(getUserId(c), id))) {
    return c.json({ error: "forbidden", message: "Not authorized for this facility or practitioner." }, 403);
  }
  const body = z.object({ reason: z.string().min(2) }).parse(await c.req.json());
  const apptRes = await db.execute({
    sql: `SELECT id, booking_ref, patient_user_id, appointment_date, slot_start FROM care_appointments WHERE id = ?`,
    args: [id],
  });
  if (!apptRes.rows.length) return c.json({ error: "Appointment not found" }, 404);
  const appt = apptRes.rows[0];

  await db.execute({
    sql: `UPDATE care_appointments SET status = 'cancelled', cancellation_reason = ?, cancelled_by_role = 'facility', updated_at = datetime('now') WHERE id = ?`,
    args: [body.reason, id],
  });
  await notifyUser({
    recipientUserId: String(appt.patient_user_id),
    appointmentId: id,
    notificationType: "appointment_declined",
    title: "Appointment could not be confirmed",
    message: `Request ${String(appt.booking_ref)} for ${String(appt.appointment_date)} at ${String(appt.slot_start)} was declined: ${body.reason}. Please pick another slot.`,
    discreetRef: String(appt.booking_ref),
  });
  return c.json({ id, status: "cancelled" });
});

careRoutes.post("/partner/walk-ins", async (c) => {
  const body = z
    .object({
      facility_id: z.string().min(1),
      practitioner_id: z.string().min(1),
      affiliation_id: z.string().min(1),
      patient_name: z.string().min(2),
      priority_level: z.enum(["routine", "urgent", "emergency_triage"]).default("routine"),
    })
    .parse(await c.req.json());

  if (!(await hasFacilityAccess(getUserId(c), body.facility_id))) {
    return c.json({ error: "forbidden", message: "Not authorized for this facility." }, 403);
  }
  const today = todayKampala();
  const nowHHMM = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(11, 16);
  const apptId = newId("care");
  const bookingRef = makeRef("PB-WALK");
  const countRes = await db.execute({
    sql: `SELECT COUNT(*) AS cnt FROM care_queue_entries WHERE facility_id = ? AND queue_date = ?`,
    args: [body.facility_id, today],
  });
  const ticketNumber = `W${String(Number(countRes.rows[0]?.cnt ?? 0) + 1).padStart(2, "0")}`;
  const priorityRank = body.priority_level === "emergency_triage" ? 20 : body.priority_level === "urgent" ? 10 : 0;

  await db.execute({
    sql: `INSERT INTO care_appointments (
            id, booking_ref, patient_user_id, practitioner_id, facility_id, affiliation_id,
            appointment_date, slot_start, slot_end, status, is_walk_in, priority_level, priority_assigned_by_user_id, arrival_instructions
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'checked_in', 1, ?, ?, ?)`,
    args: [apptId, bookingRef, getUserId(c), body.practitioner_id, body.facility_id, body.affiliation_id, today, nowHHMM, nowHHMM, body.priority_level, getUserId(c), `Walk-in: ${body.patient_name}`],
  });
  await db.execute({
    sql: `INSERT INTO care_queue_entries (id, appointment_id, facility_id, practitioner_id, queue_date, ticket_number, status, priority_rank)
          VALUES (?, ?, ?, ?, ?, ?, 'waiting', ?)`,
    args: [newId("care"), apptId, body.facility_id, body.practitioner_id, today, ticketNumber, priorityRank],
  });
  return c.json({ appointment_id: apptId, booking_ref: bookingRef, ticket_number: ticketNumber }, 201);
});

careRoutes.post("/partner/appointments/:id/delay", async (c) => {
  const id = c.req.param("id");
  if (!(await hasAppointmentPartnerAccess(getUserId(c), id))) {
    return c.json({ error: "forbidden", message: "Not authorized for this facility or practitioner." }, 403);
  }
  const body = z.object({ delay_minutes: z.number().int().min(5), delay_reason: z.string().default("") }).parse(await c.req.json());

  const apptRes = await db.execute({
    sql: `SELECT id, booking_ref, patient_user_id FROM care_appointments WHERE id = ?`,
    args: [id],
  });
  if (!apptRes.rows.length) return c.json({ error: "Appointment not found" }, 404);
  const appt = apptRes.rows[0];

  await db.execute({
    sql: `UPDATE care_appointments SET delay_minutes = ?, delay_reason = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [body.delay_minutes, body.delay_reason, id],
  });
  await notifyUser({
    recipientUserId: String(appt.patient_user_id),
    appointmentId: id,
    notificationType: "appointment_delayed",
    title: "Schedule delay notice",
    message: `Your appointment ${String(appt.booking_ref)} has an estimated delay of ${body.delay_minutes} minutes.`,
    discreetRef: String(appt.booking_ref),
  });
  return c.json({ id, delay_minutes: body.delay_minutes });
});

careRoutes.get("/partner/queue/:facilityId", async (c) => {
  const facilityId = c.req.param("facilityId");
  if (!(await hasFacilityAccess(getUserId(c), facilityId))) {
    return c.json({ error: "forbidden", message: "Not authorized for this facility queue." }, 403);
  }
  const date = c.req.query("date") ?? todayKampala();
  const res = await db.execute({
    sql: `SELECT q.id, q.appointment_id, q.ticket_number, q.status, q.priority_rank, q.checked_in_at, q.called_at,
                 a.slot_start, a.priority_level, a.is_walk_in, a.booking_ref
          FROM care_queue_entries q
          JOIN care_appointments a ON a.id = q.appointment_id
          WHERE q.facility_id = ? AND q.queue_date = ?
          ORDER BY q.priority_rank DESC, q.checked_in_at ASC`,
    args: [facilityId, date],
  });
  return c.json({ facility_id: facilityId, date, queue: res.rows });
});

careRoutes.post("/partner/queue/:entryId/status", async (c) => {
  const entryId = c.req.param("entryId");
  const entryRes = await db.execute({
    sql: `SELECT q.facility_id, q.appointment_id, q.ticket_number, a.patient_user_id, a.booking_ref
          FROM care_queue_entries q JOIN care_appointments a ON a.id = q.appointment_id
          WHERE q.id = ?`,
    args: [entryId],
  });
  if (!entryRes.rows.length) return c.json({ error: "Queue entry not found" }, 404);
  const entry = entryRes.rows[0];
  if (!(await hasFacilityAccess(getUserId(c), String(entry.facility_id)))) {
    return c.json({ error: "forbidden", message: "Not authorized for this facility queue." }, 403);
  }

  const body = z
    .object({
      status: z.enum(["waiting", "called", "attending", "completed", "skipped", "no_show"]),
      priority_rank: z.number().int().optional(),
    })
    .parse(await c.req.json());

  await db.execute({
    sql: `UPDATE care_queue_entries
          SET status = ?, priority_rank = COALESCE(?, priority_rank),
              called_at = CASE WHEN ? = 'called' THEN datetime('now') ELSE called_at END,
              completed_at = CASE WHEN ? = 'completed' THEN datetime('now') ELSE completed_at END
          WHERE id = ?`,
    args: [body.status, body.priority_rank ?? null, body.status, body.status, entryId],
  });

  const mappedApptStatus =
    body.status === "called" ? "called" :
    body.status === "attending" ? "in_consultation" :
    body.status === "completed" ? "completed" :
    body.status === "no_show" ? "no_show" : null;
  if (mappedApptStatus) {
    await db.execute({
      sql: `UPDATE care_appointments SET status = ?, updated_at = datetime('now') WHERE id = ?`,
      args: [mappedApptStatus, entry.appointment_id],
    });
  }
  if (body.status === "called") {
    await notifyUser({
      recipientUserId: String(entry.patient_user_id),
      appointmentId: String(entry.appointment_id),
      notificationType: "queue_called",
      title: "Your queue ticket has been called",
      message: `Ticket ${String(entry.ticket_number)} (${String(entry.booking_ref)}) is now being called. Please proceed to the consultation room.`,
      discreetRef: String(entry.booking_ref),
    });
  }
  return c.json({ id: entryId, status: body.status });
});

careRoutes.get("/partner/subscriptions/plans", async (c) => {
  const res = await db.execute({ sql: `SELECT * FROM care_subscription_plans WHERE is_active = 1 ORDER BY monthly_fee_ugx ASC`, args: [] });
  return c.json({ plans: res.rows });
});

careRoutes.get("/partner/subscriptions/invoices", async (c) => {
  const subscriberType = c.req.query("subscriber_type") ?? "";
  const subscriberId = c.req.query("subscriber_id") ?? "";
  if (subscriberType === "facility" && !(await hasFacilityAccess(getUserId(c), subscriberId))) {
    return c.json({ error: "forbidden" }, 403);
  }
  const res = await db.execute({
    sql: `SELECT * FROM care_subscription_invoices WHERE subscriber_type = ? AND subscriber_id = ? ORDER BY created_at DESC LIMIT 50`,
    args: [subscriberType, subscriberId],
  });
  return c.json({ invoices: res.rows });
});

careRoutes.post("/partner/subscriptions/subscribe", async (c) => {
  const body = z
    .object({
      subscriber_type: z.enum(["practitioner", "facility"]),
      subscriber_id: z.string().min(1),
      plan_code: z.string().min(1),
    })
    .parse(await c.req.json());

  const planRes = await db.execute({ sql: `SELECT * FROM care_subscription_plans WHERE code = ? AND is_active = 1`, args: [body.plan_code] });
  if (!planRes.rows.length) return c.json({ error: "Plan not found" }, 404);
  const plan = planRes.rows[0];

  const invoiceId = newId("care");
  const receiptRef = makeRef("CARE-INV");
  const now = new Date().toISOString().slice(0, 10);
  const end = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10);

  await db.execute({
    sql: `INSERT INTO care_subscription_invoices (id, subscriber_type, subscriber_id, plan_code, amount_ugx, period_start, period_end, status, receipt_ref)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [invoiceId, body.subscriber_type, body.subscriber_id, body.plan_code, Number(plan.monthly_fee_ugx ?? 0), now, end, Number(plan.monthly_fee_ugx ?? 0) === 0 ? "paid" : "pending", receiptRef],
  });

  const table = body.subscriber_type === "facility" ? "care_facilities" : "care_practitioners";
  await db.execute({
    sql: `UPDATE ${table} SET subscription_plan_code = ?, subscription_status = 'active', subscription_expires_at = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [body.plan_code, end, body.subscriber_id],
  });

  return c.json({ invoice_id: invoiceId, receipt_ref: receiptRef, plan_code: body.plan_code, amount_ugx: Number(plan.monthly_fee_ugx ?? 0) }, 201);
});

// ============================================================================
// ADMIN: VERIFICATIONS, FEATURE FLAGS, DASHBOARD, INCIDENTS
// ============================================================================

careRoutes.use("/admin/*", requireAuth, requireRole("admin"));

careRoutes.get("/admin/verifications/pending", requirePermission("care.view"), async (c) => {
  if (!(await hasTable("care_facilities"))) {
    return c.json({ facilities: [], practitioners: [], affiliations: [] });
  }
  const facilities = await db.execute({ sql: `SELECT id, name, facility_type, license_number, licensing_body, license_expires_at, district, area, verification_status, created_at FROM care_facilities WHERE verification_status = 'pending' ORDER BY created_at DESC`, args: [] });
  const practitioners = await db.execute({ sql: `SELECT id, full_name, registration_number, licensing_body, license_expires_at, qualifications, specialties_json, practitioner_type, verification_status, created_at FROM care_practitioners WHERE verification_status = 'pending' ORDER BY created_at DESC`, args: [] });
  const affiliations = await db.execute({
    sql: `SELECT a.id, a.practitioner_id, p.full_name AS practitioner_name, a.facility_id, f.name AS facility_name, a.affiliation_type, a.consultation_fee_ugx, a.status, a.created_at
          FROM care_affiliations a
          JOIN care_practitioners p ON p.id = a.practitioner_id
          JOIN care_facilities f ON f.id = a.facility_id
          WHERE a.status = 'pending' ORDER BY a.created_at DESC`,
    args: [],
  });
  return c.json({ facilities: facilities.rows, practitioners: practitioners.rows, affiliations: affiliations.rows });
});

careRoutes.post("/admin/verifications/:entityType/:id", requirePermission("care.manage"), async (c) => {
  const entityType = c.req.param("entityType") as "facility" | "practitioner" | "affiliation";
  if (!["facility", "practitioner", "affiliation"].includes(entityType)) {
    return c.json({ error: "invalid_entity_type" }, 400);
  }
  const id = c.req.param("id") ?? "";
  if (!id) return c.json({ error: "missing_id" }, 400);
  const body = z.object({ status: z.enum(["verified", "active", "suspended", "rejected", "expired"]), notes: z.string().default("") }).parse(await c.req.json());

  let previousStatus: string | null = null;
  if (entityType === "facility") {
    const prev = await db.execute({ sql: `SELECT verification_status FROM care_facilities WHERE id = ?`, args: [id] });
    previousStatus = prev.rows[0]?.verification_status ? String(prev.rows[0].verification_status) : null;
    await db.execute({ sql: `UPDATE care_facilities SET verification_status = ?, verified_by_user_id = ?, verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`, args: [body.status === "active" ? "verified" : body.status, getUserId(c), id] });
  } else if (entityType === "practitioner") {
    const prev = await db.execute({ sql: `SELECT verification_status FROM care_practitioners WHERE id = ?`, args: [id] });
    previousStatus = prev.rows[0]?.verification_status ? String(prev.rows[0].verification_status) : null;
    await db.execute({ sql: `UPDATE care_practitioners SET verification_status = ?, verified_by_user_id = ?, verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`, args: [body.status === "active" ? "verified" : body.status, getUserId(c), id] });
  } else if (entityType === "affiliation") {
    const prev = await db.execute({ sql: `SELECT status FROM care_affiliations WHERE id = ?`, args: [id] });
    previousStatus = prev.rows[0]?.status ? String(prev.rows[0].status) : null;
    const mapped = body.status === "verified" ? "active" : body.status === "rejected" || body.status === "expired" ? "ended" : body.status;
    await db.execute({ sql: `UPDATE care_affiliations SET status = ?, approved_by_admin_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`, args: [mapped, id] });
  }

  await db.execute({
    sql: `INSERT INTO care_verification_history (id, entity_type, entity_id, previous_status, new_status, actor_user_id, notes) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [newId("care"), entityType, id, previousStatus, body.status, getUserId(c), body.notes],
  });
  await logActivity({
    actor: getAdminActor(c),
    action: `care_${entityType}_verification`,
    entityType,
    entityId: id,
    summary: `Set ${entityType} ${id} verification to ${body.status}`,
    before: { status: previousStatus },
    after: { status: body.status },
  });
  return c.json({ entityType, id, status: body.status });
});

careRoutes.get("/admin/feature-flags", requirePermission("care.view"), async (c) => {
  const flags = await getCareFeatureFlags();
  return c.json({ flags });
});

careRoutes.put("/admin/feature-flags", requirePermission("settings.manage"), async (c) => {
  const body = z.record(z.string(), z.boolean()).parse(await c.req.json());
  const current = await getCareFeatureFlags();
  const next: CareFeatureFlags = { ...DEFAULT_CARE_FEATURE_FLAGS, ...current, ...body };

  await db.execute({
    sql: `INSERT INTO settings (key, value, updated_at) VALUES ('care_feature_flags', ?, datetime('now'))
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    args: [JSON.stringify(next)],
  });
  await logActivity({
    actor: getAdminActor(c),
    action: "care_feature_flags_updated",
    entityType: "settings",
    entityId: "care_feature_flags",
    summary: "Updated Peebee Care feature flags",
    before: current,
    after: next,
  });
  return c.json({ flags: next });
});

careRoutes.get("/admin/dashboard", requirePermission("care.view"), async (c) => {
  if (!(await hasTable("care_appointments"))) {
    return c.json({ appointments_by_status: [], facility_subscriptions: [], open_incidents: 0, expiring_soon: 0 });
  }
  const appts = await db.execute({
    sql: `SELECT status, COUNT(*) AS cnt FROM care_appointments GROUP BY status`,
    args: [],
  });
  const subs = await db.execute({
    sql: `SELECT subscription_plan_code, COUNT(*) AS cnt FROM care_facilities GROUP BY subscription_plan_code`,
    args: [],
  });
  const incidents = await db.execute({
    sql: `SELECT COUNT(*) AS cnt FROM care_incidents WHERE status IN ('open', 'investigating')`,
    args: [],
  });
  return c.json({
    appointments_by_status: appts.rows,
    facility_subscriptions: subs.rows,
    open_incidents: Number(incidents.rows[0]?.cnt ?? 0),
  });
});

careRoutes.get("/admin/verifications/history", requirePermission("care.view"), async (c) => {
  if (!(await hasTable("care_verification_history"))) return c.json({ history: [] });
  const res = await db.execute({
    sql: `SELECT id, entity_type, entity_id, previous_status, new_status, actor_user_id, notes, created_at
          FROM care_verification_history ORDER BY created_at DESC LIMIT 100`,
    args: [],
  });
  return c.json({ history: res.rows });
});

careRoutes.get("/admin/policies", requirePermission("care.view"), async (c) => {
  const policies = await getCareBookingPolicies();
  return c.json({ policies });
});

careRoutes.put("/admin/policies", requirePermission("settings.manage"), async (c) => {
  const body = z
    .object({
      min_notice_minutes: z.number().int().min(0).max(1440).optional(),
      max_advance_days: z.number().int().min(1).max(365).optional(),
      free_cancel_hours: z.number().int().min(0).max(168).optional(),
      default_slot_minutes: z.number().int().min(10).max(120).optional(),
      grace_period_days: z.number().int().min(1).max(90).optional(),
      allow_walk_ins: z.boolean().optional(),
    })
    .parse(await c.req.json());

  const current = await getCareBookingPolicies();
  const next = { ...current, ...body };
  await db.execute({
    sql: `INSERT INTO settings (key, value, updated_at) VALUES ('care_booking_policies', ?, datetime('now'))
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    args: [JSON.stringify(next)],
  });
  await logActivity({
    actor: getAdminActor(c),
    action: "care_booking_policies_updated",
    entityType: "settings",
    entityId: "care_booking_policies",
    summary: "Updated Peebee Care booking and queue policies",
    before: current,
    after: next,
  });
  return c.json({ policies: next });
});

careRoutes.put("/admin/plans/:code", requirePermission("settings.manage"), async (c) => {
  const code = c.req.param("code") ?? "";
  if (!code) return c.json({ error: "missing_code" }, 400);
  const body = z
    .object({
      monthly_fee_ugx: z.number().int().min(0).optional(),
      sms_allowance: z.number().int().min(0).optional(),
      additional_sms_fee_ugx: z.number().int().min(0).optional(),
      max_staff_seats: z.number().int().min(1).optional(),
      max_doctors: z.number().int().min(1).optional(),
      is_active: z.boolean().optional(),
    })
    .parse(await c.req.json());

  const existing = await db.execute({ sql: `SELECT * FROM care_subscription_plans WHERE code = ?`, args: [code] });
  if (!existing.rows.length) return c.json({ error: "Plan not found" }, 404);
  const prev = existing.rows[0];

  await db.execute({
    sql: `UPDATE care_subscription_plans
          SET monthly_fee_ugx = COALESCE(?, monthly_fee_ugx),
              sms_allowance = COALESCE(?, sms_allowance),
              additional_sms_fee_ugx = COALESCE(?, additional_sms_fee_ugx),
              max_staff_seats = COALESCE(?, max_staff_seats),
              max_doctors = COALESCE(?, max_doctors),
              is_active = COALESCE(?, is_active)
          WHERE code = ?`,
    args: [
      body.monthly_fee_ugx ?? null,
      body.sms_allowance ?? null,
      body.additional_sms_fee_ugx ?? null,
      body.max_staff_seats ?? null,
      body.max_doctors ?? null,
      body.is_active === undefined ? null : body.is_active ? 1 : 0,
      code,
    ],
  });
  const updated = await db.execute({ sql: `SELECT * FROM care_subscription_plans WHERE code = ?`, args: [code] });
  await logActivity({
    actor: getAdminActor(c),
    action: "care_subscription_plan_updated",
    entityType: "care_subscription_plan",
    entityId: code,
    summary: `Updated Peebee Care subscription plan ${code}`,
    before: prev,
    after: updated.rows[0],
  });
  return c.json({ plan: updated.rows[0] });
});

careRoutes.get("/admin/incidents", requirePermission("care.view"), async (c) => {
  if (!(await hasTable("care_incidents"))) return c.json({ incidents: [] });
  const res = await db.execute({
    sql: `SELECT id, reporter_user_id, entity_type, entity_id, category, description, status, resolution_notes, created_at
          FROM care_incidents ORDER BY created_at DESC LIMIT 100`,
    args: [],
  });
  return c.json({ incidents: res.rows });
});

careRoutes.post("/admin/incidents/:id/status", requirePermission("care.manage"), async (c) => {
  const id = c.req.param("id") ?? "";
  if (!id) return c.json({ error: "missing_id" }, 400);
  const body = z
    .object({
      status: z.enum(["investigating", "resolved", "closed"]),
      resolution_notes: z.string().default(""),
    })
    .parse(await c.req.json());

  const res = await db.execute({
    sql: `UPDATE care_incidents SET status = ?, resolution_notes = ?, assigned_admin_id = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [body.status, body.resolution_notes, getUserId(c), id],
  });
  if (res.rowsAffected === 0) return c.json({ error: "Incident not found" }, 404);
  await logActivity({
    actor: getAdminActor(c),
    action: "care_incident_updated",
    entityType: "care_incident",
    entityId: id,
    summary: `Updated Care incident ${id} to ${body.status}`,
    after: body,
  });
  return c.json({ id, status: body.status });
});

// Mount Wave 1 expansions (Queue Display, Waitlist, Diagnostics Directory, UNEPI Reminders, Family Wallets)
careRoutes.route("/", careWave1Routes);
// Mount Wave 2 & 3 foundations (Health Vault, Home Nursing, Chronic Refills [Gated OFF], Facility Analytics)
careRoutes.route("/", careWave2Routes);
// Mount Phase 2 (Clinical, Prescriptions, Pharmacy, Insurance, USSD — server-gated OFF in production)
careRoutes.route("/", carePhase2Routes);
