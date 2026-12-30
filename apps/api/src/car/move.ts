import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { newId } from "../lib/ids.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { clientIp } from "../lib/ratelimit.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { servicePaused } from "../lib/service-gate.js";
import { getCarSettings, getMatchingSettings, getPlatformEnvironment, isServiceEnabled } from "../lib/settings.js";
import { createOrderFromInput } from "../orders/routes.js";
import { visibleInWorld } from "../practice/people.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { resolveCarMatchingMode } from "./matching-choice.js";
import { scheduledAvailable, validateScheduledFor } from "./scheduled.js";
import { dealOf, moveFareBreakdown, resolveShares, type DealTerms } from "./service.js";

type Row = Record<string, unknown>;

const MAX_EVIDENCE_BYTES = 6 * 1024 * 1024;
const EVIDENCE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const QUOTE_TTL_MINUTES = 15;

export const BLOCKED_CARGO_FLAGS = new Set(["explosive", "illegal", "unverified_hazardous"]);
export const REVIEW_CARGO_FLAGS = new Set(["flammable", "chemical", "livestock", "high_value", "oversize_permit"]);

export const manifestItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  quantity: z.number().int().min(1).max(500).default(1),
  estimatedWeightKg: z.number().min(0).max(20000).optional(),
  fragile: z.boolean().default(false),
});

export const moveManifestSchema = z.object({
  loadPreset: z.enum(["Few boxes", "1–2 rooms", "Whole home", "Office", "Custom freight"]).default("Custom freight"),
  items: z.array(manifestItemSchema).min(1).max(60),
  packageCount: z.number().int().min(1).max(1000).optional(),
  estimatedWeightKg: z.number().positive().max(25000),
  estimatedVolumeM3: z.number().positive().max(100).optional(),
  maxLengthCm: z.number().int().positive().max(1500).optional(),
  maxWidthCm: z.number().int().positive().max(500).optional(),
  maxHeightCm: z.number().int().positive().max(500).optional(),
  fragile: z.boolean().default(false),
  restrictedFlags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  loadingAccess: z.enum(["ground_floor", "elevator", "stairs", "narrow_road", "loading_dock"]).default("ground_floor"),
  pickupFloors: z.number().int().min(0).max(20).default(0),
  dropoffFloors: z.number().int().min(0).max(20).default(0),
  specialInstructions: z.string().trim().max(400).optional(),
});

export type MoveManifest = z.infer<typeof moveManifestSchema>;

const moveQuoteSchema = z.object({
  categoryId: z.string().min(1),
  pickupArea: z.string().max(120).optional(),
  pickupAddress: z.string().max(240).optional(),
  pickupLat: z.number().min(-90).max(90),
  pickupLng: z.number().min(-180).max(180),
  destinationArea: z.string().max(120).optional(),
  destinationAddress: z.string().max(240).optional(),
  destinationLat: z.number().min(-90).max(90),
  destinationLng: z.number().min(-180).max(180),
  manifest: moveManifestSchema,
  helpersRequested: z.number().int().min(0).max(6).default(0),
  scheduledFor: z.string().max(40).optional(),
});

const moveBookSchema = z.object({
  quoteId: z.string().min(1),
  requestId: z.string().uuid(),
  senderName: z.string().trim().min(1).max(100).optional(),
  senderPhone: z.string().trim().min(6).max(30).optional(),
  recipientName: z.string().trim().min(1).max(100).optional(),
  recipientPhone: z.string().trim().min(6).max(30).optional(),
});

function sixDigitCode(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return String(100000 + (bytes[0]! % 900000));
}

function estimateMoveDurationMinutes(roadKm: number, weightKg: number, helpers: number): number {
  const driveMinutes = Math.max(20, Math.ceil((roadKm / 22) * 60));
  const loadMinutes = Math.max(30, Math.ceil((weightKg / (helpers > 0 ? 450 * (1 + helpers * 0.35) : 350)) * 30));
  return Math.min(480, driveMinutes + loadMinutes * 2);
}

/** Evaluates manifest suitability against category numeric limits and restricted cargo policy. */
export function evaluateMoveSuitability(category: Row, manifest: MoveManifest): {
  status: "suitable" | "requires_review" | "unsuitable";
  reasons: string[];
} {
  const reasons: string[] = [];
  let unsuitable = false;
  let needsReview = false;

  const maxPayload = category.max_payload_kg != null ? Number(category.max_payload_kg) : null;
  const maxVolume = category.max_volume_m3 != null ? Number(category.max_volume_m3) : null;
  const maxL = category.max_length_cm != null ? Number(category.max_length_cm) : null;
  const maxW = category.max_width_cm != null ? Number(category.max_width_cm) : null;
  const maxH = category.max_height_cm != null ? Number(category.max_height_cm) : null;

  if (maxPayload != null && manifest.estimatedWeightKg > maxPayload) {
    unsuitable = true;
    reasons.push(`Declared weight (${manifest.estimatedWeightKg} kg) exceeds ${String(category.name)} limit (${maxPayload} kg).`);
  }
  if (maxVolume != null && manifest.estimatedVolumeM3 != null && manifest.estimatedVolumeM3 > maxVolume) {
    unsuitable = true;
    reasons.push(`Declared volume (${manifest.estimatedVolumeM3} m³) exceeds ${String(category.name)} limit (${maxVolume} m³).`);
  }
  if (maxL != null && manifest.maxLengthCm != null && manifest.maxLengthCm > maxL) {
    unsuitable = true;
    reasons.push(`Largest item length (${manifest.maxLengthCm} cm) exceeds cargo bed length (${maxL} cm).`);
  }
  if (maxW != null && manifest.maxWidthCm != null && manifest.maxWidthCm > maxW) {
    unsuitable = true;
    reasons.push(`Largest item width (${manifest.maxWidthCm} cm) exceeds cargo bed width (${maxW} cm).`);
  }
  if (maxH != null && manifest.maxHeightCm != null && manifest.maxHeightCm > maxH) {
    unsuitable = true;
    reasons.push(`Largest item height (${manifest.maxHeightCm} cm) exceeds cargo height (${maxH} cm).`);
  }

  for (const flag of manifest.restrictedFlags) {
    const normalized = flag.toLowerCase();
    if (BLOCKED_CARGO_FLAGS.has(normalized)) {
      unsuitable = true;
      reasons.push(`Prohibited cargo type (${flag}) cannot be transported on Peebee Move.`);
    } else if (REVIEW_CARGO_FLAGS.has(normalized)) {
      needsReview = true;
      reasons.push(`Special cargo (${flag}) requires operations review before dispatch.`);
    }
  }

  return {
    status: unsuitable ? "unsuitable" : needsReview ? "requires_review" : "suitable",
    reasons,
  };
}

/** Checks whether a specific vehicle row can physically carry a Move booking's declared manifest & helpers, and has valid non-expired insurance. */
export function vehicleFitsMoveBooking(vehicle: Row, move: Row): boolean {
  if (vehicle.maintenance_until) {
    const untilMs = Date.parse(`${String(vehicle.maintenance_until).replace(" ", "T")}Z`);
    if (Number.isFinite(untilMs) && untilMs > Date.now()) return false;
  }
  if (vehicle.insurance_expiry) {
    const insDate = String(vehicle.insurance_expiry).slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(insDate) && insDate < today) return false;
  }
  const declaredWeight = move.declared_weight_kg != null ? Number(move.declared_weight_kg) : null;
  if (declaredWeight != null && vehicle.verified_payload_kg != null && Number(vehicle.verified_payload_kg) < declaredWeight) return false;
  if (move.max_item_length_cm != null && vehicle.cargo_length_cm != null && Number(vehicle.cargo_length_cm) < Number(move.max_item_length_cm)) return false;
  if (move.max_item_width_cm != null && vehicle.cargo_width_cm != null && Number(vehicle.cargo_width_cm) < Number(move.max_item_width_cm)) return false;
  if (move.max_item_height_cm != null && vehicle.cargo_height_cm != null && Number(vehicle.cargo_height_cm) < Number(move.max_item_height_cm)) return false;
  const helpersAccepted = Number(move.helpers_accepted ?? 0);
  if (helpersAccepted > 0 && vehicle.available_helpers != null && Number(vehicle.available_helpers) < helpersAccepted) return false;
  return true;
}

/** True when the driver has an overlapping scheduled Move booking in the same environment. */
export async function hasScheduledMoveConflict(
  driverId: string,
  environment: string,
  scheduledFor: string | null | undefined,
  durationMinutes: number,
  excludeOrderId?: string,
): Promise<boolean> {
  if (!scheduledFor || !(await hasTable("move_bookings"))) return false;
  const startMs = Date.parse(`${scheduledFor.replace(" ", "T")}Z`);
  if (!Number.isFinite(startMs)) return false;
  const endMs = startMs + Math.max(30, durationMinutes) * 60000;
  const existing = (await db.execute({
    sql: `SELECT mb.order_id, mb.scheduled_for, mb.estimated_duration_minutes
          FROM move_bookings mb
          JOIN orders o ON o.id = mb.order_id
          WHERE o.rider_id = ? AND mb.environment = ? AND mb.scheduled_for IS NOT NULL
            AND o.stage NOT IN ('Settle', 'Cancelled')
            AND mb.freight_stage NOT IN ('completed', 'cancelled', 'returned')
            ${excludeOrderId ? "AND mb.order_id != ?" : ""}`,
    args: excludeOrderId ? [driverId, environment, excludeOrderId] : [driverId, environment],
  })).rows as Row[];

  const bufferMs = 30 * 60000;
  for (const row of existing) {
    const otherStart = Date.parse(`${String(row.scheduled_for).replace(" ", "T")}Z`);
    if (!Number.isFinite(otherStart)) continue;
    const otherEnd = otherStart + Math.max(30, Number(row.estimated_duration_minutes ?? 90)) * 60000;
    if (startMs < otherEnd + bufferMs && endMs + bufferMs > otherStart) return true;
  }
  return false;
}

/** Counts eligible online trucks in the current world that can actually serve a Move quote. */
export async function countEligibleMoveTrucks(params: {
  categoryId: string;
  lat: number;
  lng: number;
  radiusKm: number;
  environment: "live" | "sandbox";
  manifest: MoveManifest;
  helpersNeeded: number;
  scheduledFor?: string | null;
  durationMinutes: number;
}): Promise<number> {
  const hasFreightCols = await hasColumn("vehicles", "verified_payload_kg");
  const hasInsuranceCol = await hasColumn("vehicles", "insurance_expiry");
  const asgHasEnv = await hasColumn("vehicle_assignments", "environment");
  const freshnessClause = params.environment === "sandbox" ? "" : "AND s.updated_at >= datetime('now', '-30 minutes')";
  const res = await db.execute({
    sql: `SELECT s.driver_id, s.lat, s.lng
            ${hasFreightCols ? ", v.verified_payload_kg, v.cargo_length_cm, v.cargo_width_cm, v.cargo_height_cm, v.available_helpers, v.maintenance_until" : ""}
            ${hasInsuranceCol ? ", v.insurance_expiry" : ""}
          FROM car_driver_state s
          JOIN car_partners p ON p.user_id = s.driver_id AND p.driver_status = 'approved'
            AND (p.licence_expiry IS NULL OR date(p.licence_expiry) >= date('now'))
          JOIN vehicles v ON v.id = s.vehicle_id AND v.status = 'approved' AND v.category_id = ?
          JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.driver_id = s.driver_id AND a.status = 'active'
            ${asgHasEnv ? "AND a.environment = ?" : ""}
          WHERE s.online = 1 AND s.lat IS NOT NULL AND s.lng IS NOT NULL ${freshnessClause}
            AND ${visibleInWorld(params.environment, "s.driver_id")}
            AND s.driver_id NOT IN (
              SELECT rider_id FROM orders WHERE rider_id IS NOT NULL AND environment = ? AND stage NOT IN ('Settle', 'Cancelled')
            )`,
    args: asgHasEnv ? [params.categoryId, params.environment, params.environment] : [params.categoryId, params.environment],
  });

  const pseudoMove: Row = {
    declared_weight_kg: params.manifest.estimatedWeightKg,
    max_item_length_cm: params.manifest.maxLengthCm ?? null,
    max_item_width_cm: params.manifest.maxWidthCm ?? null,
    max_item_height_cm: params.manifest.maxHeightCm ?? null,
    helpers_accepted: params.helpersNeeded,
  };

  let count = 0;
  for (const row of res.rows as Row[]) {
    if (haversineKm(params.lat, params.lng, Number(row.lat), Number(row.lng)) > params.radiusKm) continue;
    if (hasFreightCols && !vehicleFitsMoveBooking(row, pseudoMove)) continue;
    if (params.scheduledFor && (await hasScheduledMoveConflict(String(row.driver_id), params.environment, params.scheduledFor, params.durationMinutes))) continue;
    count += 1;
  }
  return count;
}

/**
 * Snapshots the active owner-driver DealTerms and category shares onto `move_bookings`
 * at the moment of driver acceptance so subsequent agreement changes cannot alter
 * already-accepted Move jobs (P0-5, Test #19).
 */
export async function snapshotMoveAgreement(orderId: string, driverId: string, vehicleId?: string | null): Promise<void> {
  if (!(await hasTable("move_bookings"))) return;
  const move = (await db.execute({ sql: "SELECT order_id, category_id, environment, agreement_snapshot_json FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (!move) return;

  const category = (await db.execute({ sql: "SELECT * FROM vehicle_categories WHERE id = ?", args: [String(move.category_id)] })).rows[0] as Row | undefined;
  const shares = resolveShares(category, (await getCarSettings()).shares);
  const withTerms = await hasColumn("vehicle_assignments", "fee_type");
  const asgHasEnv = await hasColumn("vehicle_assignments", "environment");
  const env = move.environment === "sandbox" ? "sandbox" : "live";
  const assignment = (await db.execute({
    sql: `SELECT v.id, v.owner_id, a.id AS assignment_id, a.assigned_at
            ${withTerms ? ", a.fee_type, a.owner_share_percent, a.rent_amount, a.rent_period" : ""}
          FROM vehicle_assignments a JOIN vehicles v ON v.id = a.vehicle_id
          WHERE a.driver_id = ? AND a.status = 'active' ${asgHasEnv ? "AND a.environment = ?" : ""}
          ORDER BY (v.id = ?) DESC LIMIT 1`,
    args: asgHasEnv ? [driverId, env, String(vehicleId ?? "")] : [driverId, String(vehicleId ?? "")],
  })).rows[0] as Row | undefined;

  const deal: DealTerms | null = withTerms ? dealOf(assignment) : null;
  const snapshot = JSON.stringify({
    capturedAt: new Date().toISOString(),
    assignmentId: assignment?.assignment_id ?? null,
    vehicleId: assignment?.id ?? vehicleId ?? null,
    ownerId: assignment?.owner_id ?? null,
    driverId,
    shares,
    deal,
  });

  await db.execute({
    sql: `UPDATE move_bookings
          SET agreement_snapshot_json = COALESCE(agreement_snapshot_json, ?),
              freight_stage = CASE WHEN freight_stage IN ('quoted', 'payment_pending', 'funded') THEN 'assigned' ELSE freight_stage END,
              updated_at = datetime('now')
          WHERE order_id = ?`,
    args: [snapshot, orderId],
  });
}

/** True when this order has active freight custody that must not be cleared by cancellation. */
export async function isMoveCustodyActive(orderId: string): Promise<boolean> {
  if (!(await hasTable("move_bookings"))) return false;
  const row = (await db.execute({ sql: "SELECT custody_active FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row | undefined;
  return Number(row?.custody_active ?? 0) === 1;
}

async function logMoveEvent(orderId: string, environment: string, freightStage: string, actorId: string, actorRole: string, note: string, meta?: Record<string, unknown>) {
  if (!(await hasTable("move_events"))) return;
  await db.execute({
    sql: "INSERT INTO move_events (id, order_id, environment, freight_stage, actor_id, actor_role, note, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    args: [newId("mevt"), orderId, environment, freightStage, actorId, actorRole, note, meta ? JSON.stringify(meta) : null],
  });
}

type MoveAccess = {
  move: Row;
  order: Row;
  booking: Row | undefined;
  role: "customer" | "driver" | "owner" | "admin";
};

async function loadAuthorizedMove(orderId: string, user: { sub: string; role: string }): Promise<MoveAccess | null> {
  const environment = await getPlatformEnvironment();
  const move = (await db.execute({ sql: "SELECT * FROM move_bookings WHERE order_id = ? AND environment = ?", args: [orderId, environment] })).rows[0] as Row | undefined;
  if (!move) return null;
  const order = (await db.execute({ sql: "SELECT * FROM orders WHERE id = ? AND environment = ?", args: [orderId, environment] })).rows[0] as Row | undefined;
  if (!order) return null;
  const booking = (await db.execute({ sql: "SELECT * FROM car_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row | undefined;

  if (user.role === "admin") return { move, order, booking, role: "admin" };
  if (String(move.customer_id) === user.sub) return { move, order, booking, role: "customer" };
  if (order.rider_id && String(order.rider_id) === user.sub) return { move, order, booking, role: "driver" };
  if (booking?.owner_id && String(booking.owner_id) === user.sub) return { move, order, booking, role: "owner" };
  return null;
}

// ============================================================================
// Customer, Driver, and Fleet Owner Move Routes (/v1/car/move/*)
// ============================================================================

export const moveRoutes = new Hono();
moveRoutes.use("/car/move/*", requireAuth);
moveRoutes.use("/car/vehicles/:id/freight-specs", requireAuth);

/** A pre-structured cargo booking can use its original workflow only when the
 * current authenticated driver still owns the active assignment in this world.
 * A missing or partial freight schema and arbitrary read errors are not that evidence. */
async function isAssignedLegacyMove(orderId: string, user: { sub: string; role: string }, moveBookingsExist: boolean): Promise<boolean> {
  if (user.role === "admin") return false;
  const environment = await getPlatformEnvironment();
  const result = await db.execute({
    sql: `SELECT 1 FROM orders o JOIN car_bookings b ON b.order_id = o.id
          JOIN vehicle_categories vc ON vc.id = b.category_id
          WHERE o.id = ? AND o.rider_id = ? AND o.customer_id <> ?
            AND o.environment = ? AND b.environment = o.environment AND b.customer_id = o.customer_id
            AND b.status = 'requested' AND vc.kind = 'cargo' AND o.stage NOT IN ('Settle', 'Cancelled')
            ${moveBookingsExist ? "AND NOT EXISTS (SELECT 1 FROM move_bookings mb WHERE mb.order_id = o.id)" : ""}
          LIMIT 1`,
    args: [orderId, user.sub, user.sub, environment],
  });
  return result.rows.length > 0;
}

/** Read the authorized booking before the common schema gate so a
 * confirmed legacy assignment remains recoverable even before migration 0359. */
moveRoutes.get("/car/move/bookings/:orderId", async (c) => {
  const orderId = c.req.param("orderId");
  const user = c.get("user");
  const [bookingsReady, quotesReady, revisionsReady, evidenceReady, claimsReady, eventsReady, categoryFreightReady, vehicleFreightReady] = await Promise.all([
    hasTable("move_bookings"), hasTable("move_quotes"), hasTable("move_price_revisions"), hasTable("move_evidence"), hasTable("move_claims"), hasTable("move_events"),
    hasColumn("vehicle_categories", "max_payload_kg"), hasColumn("vehicles", "verified_payload_kg"),
  ]);
  const freightArtifacts = [bookingsReady, quotesReady, revisionsReady, evidenceReady, claimsReady, eventsReady, categoryFreightReady, vehicleFreightReady];
  if (!freightArtifacts.every(Boolean)) {
    // An entirely pre-structured database may still have assigned legacy cargo.
    // Do not classify a partially applied migration as legacy.
    if (!freightArtifacts.some(Boolean) && await isAssignedLegacyMove(orderId, user, false)) {
      return c.json({ error: "legacy_move_booking", message: "This assigned cargo booking uses the original workflow." }, 409);
    }
    return c.json({ error: "migration_pending", message: "Peebee Move freight operations need a database update first." }, 503);
  }
  const access = await loadAuthorizedMove(orderId, user);
  if (!access) {
    if (await isAssignedLegacyMove(orderId, user, true)) {
      return c.json({ error: "legacy_move_booking", message: "This assigned cargo booking uses the original workflow." }, 409);
    }
    return c.json({ error: "not_found" }, 404);
  }

  const [revisions, evidence, claims, events] = await Promise.all([
    db.execute({ sql: "SELECT * FROM move_price_revisions WHERE order_id = ? ORDER BY created_at DESC", args: [orderId] }),
    db.execute({ sql: "SELECT id, phase, uploaded_by, uploader_role, caption, created_at FROM move_evidence WHERE order_id = ? ORDER BY created_at ASC", args: [orderId] }),
    db.execute({ sql: "SELECT * FROM move_claims WHERE order_id = ? ORDER BY created_at DESC", args: [orderId] }),
    db.execute({ sql: "SELECT * FROM move_events WHERE order_id = ? ORDER BY created_at ASC", args: [orderId] }),
  ]);

  const move = { ...access.move };
  // Never expose sender/recipient confirmation codes to the driver (driver must collect them from sender/recipient).
  if (access.role === "driver" || access.role === "owner") {
    delete move.loading_code;
    delete move.unloading_code;
  }

  return c.json({
    role: access.role,
    move,
    manifest: JSON.parse(String(access.move.manifest_json)),
    agreementSnapshot: access.move.agreement_snapshot_json ? JSON.parse(String(access.move.agreement_snapshot_json)) : null,
    orderStage: access.order.stage,
    revisions: revisions.rows,
    evidence: evidence.rows,
    claims: claims.rows,
    events: events.rows,
  });
});


moveRoutes.use("/car/move/*", async (c, next) => {
  if (!(await hasTable("move_bookings")) || !(await hasTable("move_quotes"))) {
    return c.json({ error: "migration_pending", message: "Peebee Move freight operations need a database update first." }, 503);
  }
  await next();
});

/**
 * 1. Issue a durable, server-signed immutable Move quote with road-distance estimate,
 * suitability check, itemized transport/helper/access pricing, and truthful supply count.
 */
moveRoutes.post("/car/move/quotes", async (c) => {
  if (!(await isServiceEnabled("ride"))) return servicePaused(c, "ride");
  if (!(await isServiceEnabled("cargo"))) return servicePaused(c, "cargo");
  const carSettings = await getCarSettings();
  if (!carSettings.enabled) return c.json({ error: "car_disabled", message: "Peebee Car isn't available right now." }, 403);

  const user = c.get("user");
  const parsed = moveQuoteSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;

  const category = (await db.execute({ sql: "SELECT * FROM vehicle_categories WHERE id = ? AND kind = 'cargo' AND active = 1", args: [d.categoryId] })).rows[0] as Row | undefined;
  if (!category) return c.json({ error: "invalid_category", message: "This Move truck class is no longer available. Choose another option." }, 400);

  let scheduledAt: string | null = null;
  if (d.scheduledFor) {
    if (!(await scheduledAvailable(carSettings.scheduled))) {
      return c.json({ error: "scheduling_unavailable", message: "Scheduling a Move isn't available right now." }, 403);
    }
    const checked = validateScheduledFor(d.scheduledFor, carSettings.scheduled);
    if ("error" in checked) return c.json({ error: "invalid_time", message: checked.error }, 400);
    scheduledAt = checked.at;
  } else if (!carSettings.onDemandEnabled) {
    return c.json({ error: "mode_disabled", message: "Booking a truck right now isn't available." }, 403);
  }

  const suitability = evaluateMoveSuitability(category, d.manifest);
  const rawStraightKm = haversineKm(d.pickupLat, d.pickupLng, d.destinationLat, d.destinationLng);
  const breakdown = moveFareBreakdown(category, rawStraightKm, {
    helpersRequested: d.helpersRequested,
    pickupFloors: d.manifest.pickupFloors,
    dropoffFloors: d.manifest.dropoffFloors,
  });
  const {
    straightLineKm,
    estimatedRoadKm,
    transportFare,
    helpersSupported,
    maxHelpers,
    helpersIncluded,
    helperFeePerHelper,
    helperFare,
    accessFare,
    totalFare,
  } = breakdown;
  if (transportFare <= 0) return c.json({ error: "no_price", message: "This truck class has no tariff configured yet." }, 409);

  const helperNote = d.helpersRequested === 0
    ? "Customer arranges loading & unloading."
    : !helpersSupported
      ? "Helpers are not contracted for this truck class — customer arranges loading."
      : helpersIncluded < d.helpersRequested
        ? `Up to ${maxHelpers} helpers supported on this truck class (${helpersIncluded} included at UGX ${helperFeePerHelper.toLocaleString("en-UG")} each).`
        : `${helpersIncluded} helper${helpersIncluded === 1 ? "" : "s"} included at UGX ${helperFeePerHelper.toLocaleString("en-UG")} each.`;
  const estimatedDurationMinutes = estimateMoveDurationMinutes(estimatedRoadKm, d.manifest.estimatedWeightKg, helpersIncluded);

  const environment = (await getPlatformEnvironment()) === "sandbox" ? "sandbox" : "live";
  const supplyAvailable = await countEligibleMoveTrucks({
    categoryId: String(category.id),
    lat: d.pickupLat,
    lng: d.pickupLng,
    radiusKm: carSettings.maxPickupKm,
    environment,
    manifest: d.manifest,
    helpersNeeded: helpersIncluded,
    scheduledFor: scheduledAt,
    durationMinutes: estimatedDurationMinutes,
  });

  const quoteId = newId("mq");
  const expiresAt = new Date(Date.now() + QUOTE_TTL_MINUTES * 60000).toISOString();
  const tariffVersion = Number(category.tariff_version ?? 1);

  await db.execute({
    sql: `INSERT INTO move_quotes (
            id, customer_id, environment, category_id, tariff_version,
            pickup_area, pickup_address, pickup_lat, pickup_lng,
            destination_area, destination_address, destination_lat, destination_lng,
            straight_line_km, estimated_road_km, distance_basis, manifest_json,
            helpers_requested, helpers_included, transport_fare, helper_fare, access_fare, total_fare,
            scheduled_for, estimated_duration_minutes, supply_available, suitability_status, suitability_notes, expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'road_estimate', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      quoteId, user.sub, environment, String(category.id), tariffVersion,
      d.pickupArea ?? null, d.pickupAddress ?? null, d.pickupLat, d.pickupLng,
      d.destinationArea ?? null, d.destinationAddress ?? null, d.destinationLat, d.destinationLng,
      straightLineKm, estimatedRoadKm, JSON.stringify(d.manifest),
      d.helpersRequested, helpersIncluded, transportFare, helperFare, accessFare, totalFare,
      scheduledAt, estimatedDurationMinutes, supplyAvailable, suitability.status,
      suitability.reasons.length ? suitability.reasons.join(" ") : null, expiresAt,
    ],
  });

  return c.json({
    quote: {
      id: quoteId,
      categoryId: String(category.id),
      categoryName: String(category.name),
      tariffVersion,
      straightLineKm,
      estimatedRoadKm,
      distanceBasis: "road_estimate",
      helpersRequested: d.helpersRequested,
      helpersIncluded,
      helpersSupported,
      maxHelpers,
      helperFeePerHelper,
      helperNote,
      transportFare,
      helperFare,
      accessFare,
      totalFare,
      estimatedDurationMinutes,
      scheduledFor: scheduledAt ? new Date(`${scheduledAt.replace(" ", "T")}Z`).toISOString() : null,
      supplyAvailable,
      supplyMessage: supplyAvailable > 0
        ? `${supplyAvailable} eligible truck${supplyAvailable === 1 ? "" : "s"} online nearby`
        : scheduledAt
          ? "No truck online right now — scheduled bookings open to eligible drivers ahead of pickup."
          : "No eligible truck is currently online nearby. You can schedule for later or try another truck class.",
      suitabilityStatus: suitability.status,
      suitabilityReasons: suitability.reasons,
      expiresAt,
    },
  }, 201);
});

/**
 * 2. Create a durable Move booking from an immutable server-issued quote.
 * Enforces tariff version, expiry, suitability, idempotent cross-session retry, and no silent substitution.
 */
moveRoutes.post("/car/move/bookings", async (c) => {
  if (!(await isServiceEnabled("ride"))) return servicePaused(c, "ride");
  if (!(await isServiceEnabled("cargo"))) return servicePaused(c, "cargo");
  const carSettings = await getCarSettings();
  if (!carSettings.enabled) return c.json({ error: "car_disabled", message: "Peebee Car isn't available right now." }, 403);

  const user = c.get("user");
  const parsed = moveBookSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const environment = (await getPlatformEnvironment()) === "sandbox" ? "sandbox" : "live";

  const quote = (await db.execute({
    sql: "SELECT * FROM move_quotes WHERE id = ? AND customer_id = ? AND environment = ?",
    args: [d.quoteId, user.sub, environment],
  })).rows[0] as Row | undefined;
  if (!quote) return c.json({ error: "quote_not_found", message: "Quote not found. Request a fresh Move quote." }, 404);

  // Idempotent cross-session retry if this quote was already consumed by this customer.
  if (quote.consumed_order_id) {
    const existingOrder = (await db.execute({ sql: "SELECT * FROM orders WHERE id = ? AND customer_id = ? AND environment = ?", args: [String(quote.consumed_order_id), user.sub, environment] })).rows[0] as Row | undefined;
    const existingMove = (await db.execute({ sql: "SELECT * FROM move_bookings WHERE order_id = ?", args: [String(quote.consumed_order_id)] })).rows[0] as Row | undefined;
    if (existingOrder && existingMove) {
      return c.json({ order: existingOrder, move: existingMove, resumed: true }, 200);
    }
  }

  if (Date.parse(String(quote.expires_at)) < Date.now()) {
    return c.json({ error: "quote_expired", message: "This Move quote has expired. Please review a fresh quote." }, 409);
  }
  if (quote.suitability_status === "unsuitable") {
    return c.json({ error: "load_unsuitable", message: String(quote.suitability_notes ?? "Declared load exceeds this truck's verified capacity or contains prohibited cargo.") }, 400);
  }

  const category = (await db.execute({ sql: "SELECT * FROM vehicle_categories WHERE id = ? AND kind = 'cargo' AND active = 1", args: [String(quote.category_id)] })).rows[0] as Row | undefined;
  if (!category) {
    return c.json({ error: "category_disabled", message: "This Move truck class is no longer active. Please choose another option." }, 409);
  }
  if (Number(category.tariff_version ?? 1) !== Number(quote.tariff_version ?? 1)) {
    return c.json({ error: "tariff_changed", message: "Truck rates or capacity limits changed since this quote. Please review an updated quote." }, 409);
  }

  // Truthful immediate supply guard: never silently accept an on-demand Move when zero eligible trucks exist.
  const manifest = JSON.parse(String(quote.manifest_json)) as MoveManifest;
  if (!quote.scheduled_for) {
    const liveSupply = await countEligibleMoveTrucks({
      categoryId: String(category.id),
      lat: Number(quote.pickup_lat),
      lng: Number(quote.pickup_lng),
      radiusKm: carSettings.maxPickupKm,
      environment,
      manifest,
      helpersNeeded: Number(quote.helpers_included ?? 0),
      scheduledFor: null,
      durationMinutes: Number(quote.estimated_duration_minutes ?? 90),
    });
    if (liveSupply === 0) {
      return c.json({
        error: "no_eligible_truck",
        message: "No eligible truck matching your load is currently online nearby. Schedule for later or select another class.",
      }, 409);
    }
  }

  const requestKey = `move-v2:${d.requestId}`;
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${user.sub}:${environment}:${requestKey}`))),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
  const listId = `list_${digest}`;
  await db.execute({
    sql: "INSERT INTO lists (id, customer_id, title, status, environment) VALUES (?, ?, ?, 'draft', ?) ON CONFLICT(id) DO NOTHING",
    args: [listId, user.sub, String(category.name), environment],
  });

  const rideMatchingMode = resolveCarMatchingMode({
    ambulance: false,
    adminMode: carSettings.matchingMode,
    followCustomerChoice: carSettings.followCustomerChoice !== false,
    customerMode: ((await db.execute({ sql: "SELECT default_matching_mode FROM users WHERE id = ?", args: [user.sub] })).rows[0] as Row | undefined)?.default_matching_mode as string | null | undefined,
    enabledModes: (await getMatchingSettings()).enabledModes,
  });

  const totalFare = Number(quote.total_fare);
  const scheduledAt = quote.scheduled_for ? String(quote.scheduled_for) : null;
  const response = await createOrderFromInput(
    c,
    {
      listId,
      type: "parcel",
      isRide: true,
      pickupArea: (quote.pickup_area as string | null) ?? undefined,
      pickupAddress: (quote.pickup_address as string | null) ?? undefined,
      pickupLat: Number(quote.pickup_lat),
      pickupLng: Number(quote.pickup_lng),
      destinationArea: (quote.destination_area as string | null) ?? undefined,
      destinationAddress: (quote.destination_address as string | null) ?? undefined,
      destinationLat: Number(quote.destination_lat),
      destinationLng: Number(quote.destination_lng),
      paymentRail: "escrow",
    },
    {
      fare: totalFare,
      matchingMode: rideMatchingMode,
      allowConcurrent: Boolean(scheduledAt),
      request: { key: `${environment}:${requestKey}`, extra: [d.quoteId, String(category.id), String(totalFare)] },
      matchingDeadlineAt:
        scheduledAt && rideMatchingMode === "customer_selects"
          ? new Date(new Date(`${scheduledAt.replace(" ", "T")}Z`).getTime() - carSettings.scheduled.openMinutes * 60000 + (await getMatchingSettings()).maxAssignmentMinutes * 60000).toISOString()
          : undefined,
    },
  );
  if (response.status >= 400) return response;
  const orderBody = (await response.clone().json()) as { order: Row };
  const orderId = String(orderBody.order.id);

  // If this was an idempotent replay on the same requestId, return the existing Move booking.
  const existingMove = (await db.execute({ sql: "SELECT * FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (existingMove) {
    return c.json({ order: orderBody.order, move: existingMove, resumed: true }, 200);
  }

  const noteReady = await hasColumn("car_bookings", "trip_note");
  const withSchedule = scheduledAt != null;
  const summaryNote = `${manifest.loadPreset} · ${manifest.estimatedWeightKg} kg${Number(quote.helpers_included) > 0 ? ` · ${quote.helpers_included} helpers` : ""}`;
  const packageCount = manifest.packageCount ?? manifest.items.reduce((sum, item) => sum + item.quantity, 0);
  const needsReview = quote.suitability_status === "requires_review";
  const loadingCode = sixDigitCode();
  const unloadingCode = sixDigitCode();

  try {
    await executeBatch([
      {
        sql: `INSERT INTO car_bookings (id, order_id, customer_id, category_id, environment${withSchedule ? ", scheduled_for" : ""}${noteReady ? ", trip_note" : ""})
              VALUES (?, ?, ?, ?, ?${withSchedule ? ", ?" : ""}${noteReady ? ", ?" : ""}) ON CONFLICT(order_id) DO NOTHING`,
        args: [newId("cbk"), orderId, user.sub, String(category.id), environment, ...(withSchedule ? [scheduledAt] : []), ...(noteReady ? [summaryNote] : [])],
      },
      {
        sql: `INSERT INTO move_bookings (
                order_id, quote_id, environment, customer_id, category_id, manifest_version, manifest_json,
                declared_weight_kg, declared_volume_m3, max_item_length_cm, max_item_width_cm, max_item_height_cm,
                package_count, fragile, restricted_review_required, restricted_review_status,
                helpers_requested, helpers_accepted, transport_fare, helper_fare, access_fare, total_agreed_fare,
                estimated_duration_minutes, scheduled_for, freight_stage,
                sender_name, sender_phone, recipient_name, recipient_phone, loading_code, unloading_code
              ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'payment_pending', ?, ?, ?, ?, ?, ?)`,
        args: [
          orderId, d.quoteId, environment, user.sub, String(category.id), String(quote.manifest_json),
          manifest.estimatedWeightKg, manifest.estimatedVolumeM3 ?? null,
          manifest.maxLengthCm ?? null, manifest.maxWidthCm ?? null, manifest.maxHeightCm ?? null,
          packageCount, manifest.fragile ? 1 : 0, needsReview ? 1 : 0, needsReview ? "pending" : "not_required",
          Number(quote.helpers_requested ?? 0), Number(quote.helpers_included ?? 0),
          Number(quote.transport_fare), Number(quote.helper_fare), Number(quote.access_fare), totalFare,
          Number(quote.estimated_duration_minutes ?? 90), scheduledAt,
          d.senderName ?? null, d.senderPhone ?? null, d.recipientName ?? null, d.recipientPhone ?? null,
          loadingCode, unloadingCode,
        ],
      },
      {
        sql: "UPDATE move_quotes SET consumed_order_id = ? WHERE id = ? AND consumed_order_id IS NULL",
        args: [orderId, d.quoteId],
      },
    ]);
  } catch (err) {
    await db.execute({ sql: "UPDATE orders SET stage = 'Cancelled', updated_at = datetime('now') WHERE id = ? AND stage IN ('Create', 'Scheduled')", args: [orderId] }).catch(() => {});
    throw err;
  }

  await logMoveEvent(orderId, environment, "payment_pending", user.sub, "customer", "Move booking created from immutable quote", {
    quoteId: d.quoteId,
    totalFare,
    helpersIncluded: Number(quote.helpers_included ?? 0),
    needsReview,
  });

  const createdMove = (await db.execute({ sql: "SELECT * FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0];
  return c.json({ order: orderBody.order, move: createdMove }, 201);
});

/**
 * 4. Driver marks arrival at collection point.
 */
moveRoutes.post("/car/move/bookings/:orderId/arrive-collection", async (c) => {
  const orderId = c.req.param("orderId");
  const user = c.get("user");
  const access = await loadAuthorizedMove(orderId, user);
  if (!access || access.role !== "driver") return c.json({ error: "forbidden" }, 403);
  const stage = String(access.move.freight_stage);
  if (!["assigned", "funded", "payment_pending", "driver_at_collection"].includes(stage)) {
    return c.json({ error: "invalid_stage", message: `Cannot mark collection arrival from stage ${stage}.` }, 409);
  }
  await db.execute({
    sql: "UPDATE move_bookings SET freight_stage = 'driver_at_collection', driver_arrived_collection_at = COALESCE(driver_arrived_collection_at, datetime('now')), updated_at = datetime('now') WHERE order_id = ?",
    args: [orderId],
  });
  await db.execute({
    sql: "UPDATE orders SET stage = 'Arrived', rider_arrived_at = COALESCE(rider_arrived_at, datetime('now')), updated_at = datetime('now') WHERE id = ? AND stage IN ('Shop', 'Deliver')",
    args: [orderId],
  });
  await logMoveEvent(orderId, String(access.move.environment), "driver_at_collection", user.sub, "driver", "Driver arrived at collection point");
  return c.json({ ok: true, freightStage: "driver_at_collection" });
});

/**
 * 5. Dual manifest inspection & agreement at collection (locks manifest).
 */
moveRoutes.post("/car/move/bookings/:orderId/manifest-confirm", async (c) => {
  const orderId = c.req.param("orderId");
  const user = c.get("user");
  const access = await loadAuthorizedMove(orderId, user);
  if (!access || !["customer", "driver"].includes(access.role)) return c.json({ error: "forbidden" }, 403);

  const stage = String(access.move.freight_stage);
  if (!["assigned", "funded", "driver_at_collection", "manifest_agreed"].includes(stage)) {
    return c.json({ error: "invalid_stage", message: `Manifest cannot be confirmed in stage ${stage}.` }, 409);
  }

  const col = access.role === "driver" ? "manifest_driver_agreed_at" : "manifest_sender_agreed_at";
  await db.execute({
    sql: `UPDATE move_bookings SET ${col} = COALESCE(${col}, datetime('now')), updated_at = datetime('now') WHERE order_id = ?`,
    args: [orderId],
  });

  const updated = (await db.execute({ sql: "SELECT manifest_driver_agreed_at, manifest_sender_agreed_at FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row;
  const bothAgreed = Boolean(updated.manifest_driver_agreed_at && updated.manifest_sender_agreed_at);
  if (bothAgreed) {
    await db.execute({
      sql: "UPDATE move_bookings SET freight_stage = 'manifest_agreed', manifest_locked_at = COALESCE(manifest_locked_at, datetime('now')), updated_at = datetime('now') WHERE order_id = ?",
      args: [orderId],
    });
  }
  await logMoveEvent(orderId, String(access.move.environment), bothAgreed ? "manifest_agreed" : stage, user.sub, access.role, `${access.role} confirmed freight manifest`);
  return c.json({ ok: true, bothAgreed, freightStage: bothAgreed ? "manifest_agreed" : stage });
});

/**
 * 6. Dual loading & custody handover confirmation.
 * Driver can confirm with optional sender loadingCode (for off-app/delegated sender),
 * or Customer/Sender confirms directly in-app. Once both confirm, custody_active = 1!
 */
moveRoutes.post("/car/move/bookings/:orderId/loading-confirm", async (c) => {
  const orderId = c.req.param("orderId");
  const user = c.get("user");
  const access = await loadAuthorizedMove(orderId, user);
  if (!access || !["customer", "driver"].includes(access.role)) return c.json({ error: "forbidden" }, 403);

  const parsed = z.object({
    loadingCode: z.string().trim().length(6).optional(),
    conditionNote: z.string().trim().max(400).optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const stage = String(access.move.freight_stage);
  if (!["driver_at_collection", "manifest_agreed", "loaded_in_custody"].includes(stage)) {
    return c.json({ error: "invalid_stage", message: `Loading cannot be confirmed from stage ${stage}.` }, 409);
  }
  if (Number(access.move.restricted_review_required) === 1 && access.move.restricted_review_status !== "approved") {
    return c.json({ error: "restricted_review_pending", message: "Special cargo requires operations approval before loading." }, 409);
  }

  // Require payment confirmation before loading custody begins.
  const paid = (await db.execute({
    sql: "SELECT 1 FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful' LIMIT 1",
    args: [orderId],
  })).rows.length > 0;
  if (!paid) {
    return c.json({ error: "payment_required", message: "Payment must be verified before loading custody can start." }, 409);
  }

  let senderConfirmedNow = access.role === "customer";
  if (access.role === "driver" && parsed.data.loadingCode) {
    if (parsed.data.loadingCode !== String(access.move.loading_code ?? "")) {
      return c.json({ error: "invalid_loading_code", message: "The sender's loading code does not match." }, 400);
    }
    senderConfirmedNow = true;
  }

  const sets: string[] = ["updated_at = datetime('now')"];
  const args: Array<string | number | null> = [];
  if (access.role === "driver") sets.push("loading_driver_confirmed_at = COALESCE(loading_driver_confirmed_at, datetime('now'))");
  if (senderConfirmedNow) sets.push("loading_sender_confirmed_at = COALESCE(loading_sender_confirmed_at, datetime('now'))");
  if (parsed.data.conditionNote) {
    sets.push("loading_condition_note = ?");
    args.push(parsed.data.conditionNote);
  }
  args.push(orderId);
  await db.execute({ sql: `UPDATE move_bookings SET ${sets.join(", ")} WHERE order_id = ?`, args });

  const updated = (await db.execute({ sql: "SELECT loading_driver_confirmed_at, loading_sender_confirmed_at FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row;
  const custodyStarted = Boolean(updated.loading_driver_confirmed_at && updated.loading_sender_confirmed_at);

  if (custodyStarted) {
    await executeBatch([
      {
        sql: `UPDATE move_bookings
              SET freight_stage = 'loaded_in_custody', custody_active = 1,
                  manifest_locked_at = COALESCE(manifest_locked_at, datetime('now')),
                  updated_at = datetime('now')
              WHERE order_id = ?`,
        args: [orderId],
      },
      {
        sql: "UPDATE orders SET stage = 'PickedUp', updated_at = datetime('now') WHERE id = ? AND stage NOT IN ('Settle', 'Cancelled')",
        args: [orderId],
      },
    ]);
  }

  await logMoveEvent(orderId, String(access.move.environment), custodyStarted ? "loaded_in_custody" : stage, user.sub, access.role, custodyStarted ? "Dual loading confirmed — cargo now in driver custody" : `${access.role} confirmed loading`, {
    conditionNote: parsed.data.conditionNote ?? null,
    viaLoadingCode: access.role === "driver" && Boolean(parsed.data.loadingCode),
  });

  return c.json({ ok: true, custodyActive: custodyStarted, freightStage: custodyStarted ? "loaded_in_custody" : stage });
});

/**
 * 7. Driver transit updates: depart (in_transit) or arrive at destination (arrived_destination).
 */
moveRoutes.post("/car/move/bookings/:orderId/transit", async (c) => {
  const orderId = c.req.param("orderId");
  const user = c.get("user");
  const access = await loadAuthorizedMove(orderId, user);
  if (!access || access.role !== "driver") return c.json({ error: "forbidden" }, 403);

  const parsed = z.object({ action: z.enum(["depart", "arrive_destination"]) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);

  const stage = String(access.move.freight_stage);
  if (parsed.data.action === "depart") {
    if (!["loaded_in_custody", "in_transit"].includes(stage)) {
      return c.json({ error: "invalid_stage", message: "Cargo must be loaded and confirmed in custody before departing." }, 409);
    }
    await db.execute({
      sql: "UPDATE move_bookings SET freight_stage = 'in_transit', departed_at = COALESCE(departed_at, datetime('now')), updated_at = datetime('now') WHERE order_id = ?",
      args: [orderId],
    });
    await logMoveEvent(orderId, String(access.move.environment), "in_transit", user.sub, "driver", "Truck departed with cargo in transit");
    return c.json({ ok: true, freightStage: "in_transit" });
  }

  if (!["loaded_in_custody", "in_transit", "arrived_destination"].includes(stage)) {
    return c.json({ error: "invalid_stage", message: "Truck must be in transit before marking destination arrival." }, 409);
  }
  await db.execute({
    sql: "UPDATE move_bookings SET freight_stage = 'arrived_destination', arrived_destination_at = COALESCE(arrived_destination_at, datetime('now')), updated_at = datetime('now') WHERE order_id = ?",
    args: [orderId],
  });
  await logMoveEvent(orderId, String(access.move.environment), "arrived_destination", user.sub, "driver", "Truck arrived at destination for unloading");
  return c.json({ ok: true, freightStage: "arrived_destination" });
});

/**
 * 8. Authorized recipient / customer & driver unloading and condition confirmation.
 * Good condition completes custody handover; partial/damaged/refused opens an exception hold + claim!
 */
moveRoutes.post("/car/move/bookings/:orderId/unloading-confirm", async (c) => {
  const orderId = c.req.param("orderId");
  const user = c.get("user");
  const access = await loadAuthorizedMove(orderId, user);
  if (!access || !["customer", "driver"].includes(access.role)) return c.json({ error: "forbidden" }, 403);

  const parsed = z.object({
    condition: z.enum(["good", "partial", "damaged", "refused"]).default("good"),
    conditionNote: z.string().trim().max(500).optional(),
    unloadingCode: z.string().trim().length(6).optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const stage = String(access.move.freight_stage);
  if (!["loaded_in_custody", "in_transit", "arrived_destination", "unloaded_confirmed"].includes(stage)) {
    return c.json({ error: "invalid_stage", message: `Unloading cannot be confirmed from stage ${stage}.` }, 409);
  }

  let recipientConfirmedNow = access.role === "customer";
  if (access.role === "driver" && parsed.data.unloadingCode) {
    if (parsed.data.unloadingCode !== String(access.move.unloading_code ?? "")) {
      return c.json({ error: "invalid_unloading_code", message: "The recipient's unloading confirmation code does not match." }, 400);
    }
    recipientConfirmedNow = true;
  }

  const sets: string[] = ["unloading_condition = ?", "unloading_condition_note = COALESCE(?, unloading_condition_note)", "updated_at = datetime('now')"];
  const args: Array<string | number | null> = [parsed.data.condition, parsed.data.conditionNote ?? null];
  if (access.role === "driver") sets.push("unloading_driver_confirmed_at = COALESCE(unloading_driver_confirmed_at, datetime('now'))");
  if (recipientConfirmedNow) sets.push("unloading_recipient_confirmed_at = COALESCE(unloading_recipient_confirmed_at, datetime('now'))");
  args.push(orderId);
  await db.execute({ sql: `UPDATE move_bookings SET ${sets.join(", ")} WHERE order_id = ?`, args });

  // If damaged, partial, or refused: hold in exception_hold and open a claim automatically!
  if (parsed.data.condition !== "good") {
    const claimId = newId("mclm");
    const kind = parsed.data.condition === "damaged" ? "damaged" : parsed.data.condition === "partial" ? "partial_delivery" : "refused_load";
    await executeBatch([
      {
        sql: "UPDATE move_bookings SET freight_stage = 'exception_hold', updated_at = datetime('now') WHERE order_id = ?",
        args: [orderId],
      },
      {
        sql: `INSERT INTO move_claims (id, order_id, environment, reported_by, reporter_role, kind, description, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`,
        args: [claimId, orderId, String(access.move.environment), user.sub, access.role, kind, parsed.data.conditionNote ?? `Unloading reported as ${parsed.data.condition}`],
      },
    ]);
    await logMoveEvent(orderId, String(access.move.environment), "exception_hold", user.sub, access.role, `Unloading exception recorded (${parsed.data.condition})`, { claimId });
    return c.json({ ok: true, freightStage: "exception_hold", claimId, custodyActive: true });
  }

  const updated = (await db.execute({ sql: "SELECT unloading_driver_confirmed_at, unloading_recipient_confirmed_at FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row;
  const bothConfirmed = Boolean(updated.unloading_driver_confirmed_at && updated.unloading_recipient_confirmed_at);
  if (bothConfirmed) {
    await executeBatch([
      {
        sql: "UPDATE move_bookings SET freight_stage = 'unloaded_confirmed', custody_active = 0, updated_at = datetime('now') WHERE order_id = ?",
        args: [orderId],
      },
      {
        sql: "UPDATE orders SET stage = 'Handover', updated_at = datetime('now') WHERE id = ? AND stage NOT IN ('Settle', 'Cancelled')",
        args: [orderId],
      },
    ]);
  }
  await logMoveEvent(orderId, String(access.move.environment), bothConfirmed ? "unloaded_confirmed" : stage, user.sub, access.role, bothConfirmed ? "Unloading confirmed in good condition — custody released" : `${access.role} confirmed unloading`);
  return c.json({ ok: true, bothConfirmed, custodyActive: !bothConfirmed, freightStage: bothConfirmed ? "unloaded_confirmed" : stage });
});

/**
 * 9. Price revisions / extras (P0-2, Test #17): Driver proposes, Customer approves/rejects.
 * Driver can NEVER unilaterally increase the agreed total.
 */
moveRoutes.post("/car/move/bookings/:orderId/revisions", async (c) => {
  const orderId = c.req.param("orderId");
  const user = c.get("user");
  const access = await loadAuthorizedMove(orderId, user);
  if (!access || access.role !== "driver") return c.json({ error: "forbidden" }, 403);

  const parsed = z.object({
    reason: z.enum(["extra_distance", "stairs_access", "extra_labor", "waiting_time", "load_change", "extra_stop"]),
    details: z.string().trim().min(3).max(400),
    deltaAmount: z.number().int().min(1000).max(5_000_000),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const id = newId("mrev");
  await db.execute({
    sql: "INSERT INTO move_price_revisions (id, order_id, environment, proposed_by, reason, details, delta_amount, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')",
    args: [id, orderId, String(access.move.environment), user.sub, parsed.data.reason, parsed.data.details, parsed.data.deltaAmount],
  });
  await logMoveEvent(orderId, String(access.move.environment), String(access.move.freight_stage), user.sub, "driver", `Proposed price revision (+UGX ${parsed.data.deltaAmount.toLocaleString("en-UG")}): ${parsed.data.reason}`);
  return c.json({ id, status: "pending" }, 201);
});

moveRoutes.post("/car/move/bookings/:orderId/revisions/:revId/decide", async (c) => {
  const orderId = c.req.param("orderId");
  const revId = c.req.param("revId");
  const user = c.get("user");
  const access = await loadAuthorizedMove(orderId, user);
  if (!access || access.role !== "customer") return c.json({ error: "forbidden" }, 403);

  const parsed = z.object({ approve: z.boolean() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);

  const rev = (await db.execute({ sql: "SELECT * FROM move_price_revisions WHERE id = ? AND order_id = ? AND status = 'pending'", args: [revId, orderId] })).rows[0] as Row | undefined;
  if (!rev) return c.json({ error: "not_found" }, 404);

  if (!parsed.data.approve) {
    await db.execute({ sql: "UPDATE move_price_revisions SET status = 'rejected', decided_by = ?, decided_at = datetime('now') WHERE id = ?", args: [user.sub, revId] });
    await logMoveEvent(orderId, String(access.move.environment), String(access.move.freight_stage), user.sub, "customer", "Customer rejected price revision");
    return c.json({ ok: true, status: "rejected" });
  }

  const delta = Number(rev.delta_amount);
  await executeBatch([
    {
      sql: "UPDATE move_price_revisions SET status = 'approved', decided_by = ?, decided_at = datetime('now') WHERE id = ? AND status = 'pending'",
      args: [user.sub, revId],
    },
    requireChangedRow,
    {
      sql: "UPDATE move_bookings SET revised_extras_fare = revised_extras_fare + ?, total_agreed_fare = total_agreed_fare + ?, updated_at = datetime('now') WHERE order_id = ?",
      args: [delta, delta, orderId],
    },
    {
      sql: "UPDATE orders SET final_total = COALESCE(final_total, estimated_total) + ?, updated_at = datetime('now') WHERE id = ?",
      args: [delta, orderId],
    },
  ]);
  await logMoveEvent(orderId, String(access.move.environment), String(access.move.freight_stage), user.sub, "customer", `Customer approved price revision (+UGX ${delta.toLocaleString("en-UG")})`);
  return c.json({ ok: true, status: "approved", deltaAmount: delta });
});

/**
 * 10. Privacy-scoped Move custody evidence photos (P0-1, P0-3, P1-7, Test #20).
 */
moveRoutes.post("/car/move/bookings/:orderId/evidence", async (c) => {
  const orderId = c.req.param("orderId");
  const user = c.get("user");
  const access = await loadAuthorizedMove(orderId, user);
  if (!access) return c.json({ error: "not_found" }, 404);

  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  const phase = String(form?.get("phase") ?? "loading");
  const caption = typeof form?.get("caption") === "string" ? String(form.get("caption")).trim().slice(0, 240) : null;
  if (!(file instanceof File)) return c.json({ error: "invalid_body", message: "Attach a photo." }, 400);
  if (!["manifest", "loading", "transit_issue", "unloading", "return", "claim"].includes(phase)) {
    return c.json({ error: "invalid_phase" }, 400);
  }
  if (!EVIDENCE_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type", message: "Evidence photos must be JPEG, PNG or WebP." }, 400);
  if (file.size > MAX_EVIDENCE_BYTES) return c.json({ error: "file_too_large", message: "Photo must be 6 MB or smaller." }, 400);

  const id = newId("mev");
  const key = `move/${orderId}/${phase}/${id}.${extensionForMime(file.type, "jpg")}`;
  await getR2Bucket().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  await db.execute({
    sql: "INSERT INTO move_evidence (id, order_id, environment, phase, uploaded_by, uploader_role, object_key, caption) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    args: [id, orderId, String(access.move.environment), phase, user.sub, access.role, key, caption],
  });
  return c.json({ id, phase }, 201);
});

moveRoutes.get("/car/move/bookings/:orderId/evidence/:evidenceId", async (c) => {
  const orderId = c.req.param("orderId");
  const evidenceId = c.req.param("evidenceId");
  const access = await loadAuthorizedMove(orderId, c.get("user"));
  if (!access) return c.json({ error: "not_found" }, 404);

  const row = (await db.execute({
    sql: "SELECT object_key FROM move_evidence WHERE id = ? AND order_id = ? AND environment = ?",
    args: [evidenceId, orderId, String(access.move.environment)],
  })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  const object = await getR2Bucket().get(String(row.object_key));
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, {
    headers: { ...uploadResponseHeaders(object.httpMetadata?.contentType, "application/octet-stream"), "Cache-Control": "private, no-store" },
  });
});

/**
 * 11. Claims & Incidents (P0-3, P1-6, P1-7, Test #14, #16).
 */
moveRoutes.post("/car/move/bookings/:orderId/claims", async (c) => {
  const orderId = c.req.param("orderId");
  const user = c.get("user");
  const access = await loadAuthorizedMove(orderId, user);
  if (!access) return c.json({ error: "not_found" }, 404);

  const parsed = z.object({
    kind: z.enum(["damaged", "missing", "partial_delivery", "inaccessible", "refused_load", "vehicle_failure", "driver_no_show", "off_network_handover", "other"]),
    description: z.string().trim().min(5).max(1000),
    affectedItems: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
    claimedAmount: z.number().int().min(0).max(50_000_000).default(0),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const id = newId("mclm");
  await db.execute({
    sql: `INSERT INTO move_claims (id, order_id, environment, reported_by, reporter_role, kind, affected_items_json, description, claimed_amount, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
    args: [id, orderId, String(access.move.environment), user.sub, access.role, parsed.data.kind, JSON.stringify(parsed.data.affectedItems), parsed.data.description, parsed.data.claimedAmount],
  });
  if (Number(access.move.custody_active) === 1 || ["vehicle_failure", "refused_load", "inaccessible"].includes(parsed.data.kind)) {
    await db.execute({ sql: "UPDATE move_bookings SET freight_stage = 'exception_hold', updated_at = datetime('now') WHERE order_id = ?", args: [orderId] });
  }
  await logMoveEvent(orderId, String(access.move.environment), "exception_hold", user.sub, access.role, `Claim/incident opened (${parsed.data.kind})`, { claimId: id });
  return c.json({ id, status: "open" }, 201);
});

/**
 * 12. Controlled post-custody return or recovery (Test #16).
 * Goods in custody can only be cleared via verified return-to-sender or authorized handover, never silently stranded.
 */
moveRoutes.post("/car/move/bookings/:orderId/recovery", async (c) => {
  const orderId = c.req.param("orderId");
  const user = c.get("user");
  const access = await loadAuthorizedMove(orderId, user);
  if (!access || !["customer", "driver", "admin"].includes(access.role)) return c.json({ error: "forbidden" }, 403);

  const parsed = z.object({
    action: z.enum(["confirm_return_to_sender", "release_for_rematch"]),
    loadingCode: z.string().trim().length(6).optional(),
    note: z.string().trim().min(3).max(400),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  if (parsed.data.action === "release_for_rematch") {
    if (Number(access.move.custody_active) === 1) {
      return c.json({ error: "custody_active", message: "Cargo is already loaded in custody. Confirm safe return or admin-coordinated transfer instead of rematching." }, 409);
    }
    const driverId = access.order.rider_id ? String(access.order.rider_id) : null;
    if (driverId) {
      await db.execute({ sql: "INSERT OR IGNORE INTO order_rider_exclusions (order_id, rider_id) VALUES (?, ?)", args: [orderId, driverId] });
      await db.execute({ sql: "DELETE FROM rider_order_locks WHERE order_id = ?", args: [orderId] });
    }
    const paid = (await db.execute({ sql: "SELECT 1 FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful' LIMIT 1", args: [orderId] })).rows.length > 0;
    await executeBatch([
      { sql: "UPDATE orders SET rider_id = NULL, stage = ?, updated_at = datetime('now') WHERE id = ?", args: [paid ? "Match" : "Create", orderId] },
      { sql: "UPDATE car_bookings SET driver_id = NULL, vehicle_id = NULL, owner_id = NULL, updated_at = datetime('now') WHERE order_id = ?", args: [orderId] },
      { sql: "UPDATE move_bookings SET freight_stage = ?, agreement_snapshot_json = NULL, updated_at = datetime('now') WHERE order_id = ?", args: [paid ? "funded" : "payment_pending", orderId] },
    ]);
    await logMoveEvent(orderId, String(access.move.environment), paid ? "funded" : "payment_pending", user.sub, access.role, `Released for rematch: ${parsed.data.note}`);
    return c.json({ ok: true, freightStage: paid ? "funded" : "payment_pending" });
  }

  // confirm_return_to_sender: requires customer or admin, OR driver with sender's loadingCode.
  if (access.role === "driver" && parsed.data.loadingCode !== String(access.move.loading_code ?? "")) {
    return c.json({ error: "sender_proof_required", message: "Return to sender requires customer confirmation or the sender's 6-digit code." }, 400);
  }
  await db.execute({
    sql: "UPDATE move_bookings SET freight_stage = 'returned', custody_active = 0, updated_at = datetime('now') WHERE order_id = ?",
    args: [orderId],
  });
  await logMoveEvent(orderId, String(access.move.environment), "returned", user.sub, access.role, `Cargo returned to sender: ${parsed.data.note}`);
  return c.json({ ok: true, freightStage: "returned", custodyActive: false });
});

/**
 * 13. Fleet owner updates their truck's freight specs, helper availability, and maintenance downtime (P1-6).
 */
moveRoutes.patch("/car/vehicles/:id/freight-specs", async (c) => {
  if (!(await hasColumn("vehicles", "verified_payload_kg"))) {
    return c.json({ error: "migration_pending", message: "Freight vehicle specifications need a database update first." }, 503);
  }
  const vehicleId = c.req.param("id");
  const user = c.get("user");
  const parsed = z.object({
    availableHelpers: z.number().int().min(0).max(6).optional(),
    maintenanceUntil: z.string().datetime().nullable().optional(),
    cargoLengthCm: z.number().int().positive().max(1500).nullable().optional(),
    cargoWidthCm: z.number().int().positive().max(500).nullable().optional(),
    cargoHeightCm: z.number().int().positive().max(500).nullable().optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const maintenanceDb = parsed.data.maintenanceUntil
    ? new Date(parsed.data.maintenanceUntil).toISOString().slice(0, 19).replace("T", " ")
    : parsed.data.maintenanceUntil === null ? null : undefined;

  const sets: string[] = ["updated_at = datetime('now')"];
  const args: Array<string | number | null> = [];
  if (parsed.data.availableHelpers !== undefined) { sets.push("available_helpers = ?"); args.push(parsed.data.availableHelpers); }
  if (maintenanceDb !== undefined) { sets.push("maintenance_until = ?"); args.push(maintenanceDb); }
  if (parsed.data.cargoLengthCm !== undefined) { sets.push("cargo_length_cm = ?"); args.push(parsed.data.cargoLengthCm); }
  if (parsed.data.cargoWidthCm !== undefined) { sets.push("cargo_width_cm = ?"); args.push(parsed.data.cargoWidthCm); }
  if (parsed.data.cargoHeightCm !== undefined) { sets.push("cargo_height_cm = ?"); args.push(parsed.data.cargoHeightCm); }
  args.push(vehicleId, user.sub);

  const res = await db.execute({ sql: `UPDATE vehicles SET ${sets.join(", ")} WHERE id = ? AND owner_id = ?`, args });
  if (res.rowsAffected === 0) return c.json({ error: "not_found" }, 404);
  return c.json({ ok: true });
});

// ============================================================================
// Admin Move Operations, Verification, Restricted Review & Dual-Control Claims
// ============================================================================

export const moveAdminRoutes = new Hono();
moveAdminRoutes.use("/admin/car/move/*", requireAuth, requireRole("admin"));
moveAdminRoutes.use("/admin/car/vehicles/:id/verify-freight", requireAuth, requireRole("admin"));

/** Admin verifies a truck's actual permissible payload & cargo dimensions (P0-1, P1-7). */
moveAdminRoutes.post("/admin/car/vehicles/:id/verify-freight", requirePermission("car.manage"), async (c) => {
  if (!(await hasColumn("vehicles", "verified_payload_kg"))) {
    return c.json({ error: "migration_pending" }, 503);
  }
  const vehicleId = c.req.param("id") as string;
  const admin = c.get("user");
  const parsed = z.object({
    verifiedPayloadKg: z.number().int().positive().max(30000),
    cargoLengthCm: z.number().int().positive().max(1500).nullable().optional(),
    cargoWidthCm: z.number().int().positive().max(500).nullable().optional(),
    cargoHeightCm: z.number().int().positive().max(500).nullable().optional(),
    availableHelpers: z.number().int().min(0).max(6).optional(),
    notes: z.string().trim().max(500).optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const res = await db.execute({
    sql: `UPDATE vehicles
          SET verified_payload_kg = ?,
              cargo_length_cm = COALESCE(?, cargo_length_cm),
              cargo_width_cm = COALESCE(?, cargo_width_cm),
              cargo_height_cm = COALESCE(?, cargo_height_cm),
              available_helpers = COALESCE(?, available_helpers),
              cargo_verified_at = datetime('now'),
              cargo_verified_by = ?,
              cargo_verification_notes = ?,
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      parsed.data.verifiedPayloadKg,
      parsed.data.cargoLengthCm ?? null,
      parsed.data.cargoWidthCm ?? null,
      parsed.data.cargoHeightCm ?? null,
      parsed.data.availableHelpers ?? null,
      admin.sub,
      parsed.data.notes ?? null,
      vehicleId,
    ],
  });
  if (res.rowsAffected === 0) return c.json({ error: "not_found" }, 404);
  await logActivity({
    actor: admin,
    action: "car.vehicle.verify_freight",
    entityType: "vehicle",
    entityId: vehicleId,
    summary: `Verified truck payload (${parsed.data.verifiedPayloadKg} kg)`,
    after: parsed.data,
    ip: clientIp(c),
  });
  return c.json({ ok: true });
});

/** Admin Move operational queue (environment-scoped, highlights active custody & pending review). */
moveAdminRoutes.get("/admin/car/move/queue", requirePermission("car.view"), async (c) => {
  if (!(await hasTable("move_bookings"))) return c.json({ bookings: [], openClaimsCount: 0, activeCustodyCount: 0 });
  const environment = await getPlatformEnvironment();
  const stageFilter = c.req.query("stage");
  const custodyOnly = c.req.query("custodyOnly") === "1";

  const where: string[] = ["mb.environment = ?"];
  const args: Array<string | number | null> = [environment];
  if (stageFilter) { where.push("mb.freight_stage = ?"); args.push(stageFilter); }
  if (custodyOnly) where.push("mb.custody_active = 1");

  const rows = (await db.execute({
    sql: `SELECT mb.*, o.stage AS order_stage, o.pickup_area, o.destination_area,
                 cat.name AS category_name, cu.name AS customer_name, du.name AS driver_name,
                 (SELECT COUNT(*) FROM move_claims mc WHERE mc.order_id = mb.order_id AND mc.status IN ('open', 'under_review', 'approved_for_finance')) AS open_claims
          FROM move_bookings mb
          JOIN orders o ON o.id = mb.order_id
          JOIN vehicle_categories cat ON cat.id = mb.category_id
          JOIN users cu ON cu.id = mb.customer_id
          LEFT JOIN users du ON du.id = o.rider_id
          WHERE ${where.join(" AND ")}
          ORDER BY mb.custody_active DESC, mb.created_at DESC LIMIT 200`,
    args,
  })).rows as Row[];

  const counts = (await db.execute({
    sql: `SELECT
            (SELECT COUNT(*) FROM move_bookings WHERE environment = ? AND custody_active = 1) AS active_custody,
            (SELECT COUNT(*) FROM move_claims WHERE environment = ? AND status IN ('open', 'under_review', 'approved_for_finance')) AS open_claims`,
    args: [environment, environment],
  })).rows[0] as Row;

  return c.json({
    environment,
    bookings: rows.map(({ loading_code, unloading_code, ...rest }) => rest),
    activeCustodyCount: Number(counts?.active_custody ?? 0),
    openClaimsCount: Number(counts?.open_claims ?? 0),
  });
});

/** Admin reviews a restricted-cargo Move booking before it can be dispatched or loaded. */
moveAdminRoutes.post("/admin/car/move/bookings/:orderId/review-restricted", requirePermission("car.manage"), async (c) => {
  if (!(await hasTable("move_bookings"))) return c.json({ error: "migration_pending" }, 503);
  const orderId = c.req.param("orderId") as string;
  const admin = c.get("user");
  const environment = await getPlatformEnvironment();
  const parsed = z.object({
    status: z.enum(["approved", "rejected"]),
    note: z.string().trim().min(3).max(500),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const res = await db.execute({
    sql: `UPDATE move_bookings
          SET restricted_review_status = ?, restricted_reviewed_by = ?, restricted_reviewed_at = datetime('now'),
              restricted_review_note = ?, updated_at = datetime('now')
          WHERE order_id = ? AND environment = ? AND restricted_review_required = 1`,
    args: [parsed.data.status, admin.sub, parsed.data.note, orderId, environment],
  });
  if (res.rowsAffected === 0) return c.json({ error: "not_found" }, 404);
  await logMoveEvent(orderId, environment, "restricted_review", admin.sub, "admin", `Restricted cargo review ${parsed.data.status}: ${parsed.data.note}`);
  await logActivity({ actor: admin, action: "move.restricted.review", entityType: "order", entityId: orderId, summary: `Move restricted cargo ${parsed.data.status}`, after: parsed.data, ip: clientIp(c) });
  return c.json({ ok: true });
});

/** Admin lists Move claims in the current environment. */
moveAdminRoutes.get("/admin/car/move/claims", requirePermission("car.view"), async (c) => {
  if (!(await hasTable("move_claims"))) return c.json({ claims: [] });
  const environment = await getPlatformEnvironment();
  const status = c.req.query("status");
  const rows = (await db.execute({
    sql: `SELECT mc.*, cu.name AS customer_name, ru.name AS reporter_name, mb.freight_stage, mb.custody_active, mb.total_agreed_fare
          FROM move_claims mc
          JOIN move_bookings mb ON mb.order_id = mc.order_id
          JOIN users cu ON cu.id = mb.customer_id
          JOIN users ru ON ru.id = mc.reported_by
          WHERE mc.environment = ? ${status ? "AND mc.status = ?" : ""}
          ORDER BY CASE mc.status WHEN 'open' THEN 0 WHEN 'under_review' THEN 1 WHEN 'approved_for_finance' THEN 2 ELSE 3 END, mc.created_at DESC
          LIMIT 200`,
    args: status ? [environment, status] : [environment],
  })).rows;
  return c.json({ environment, claims: rows });
});

/**
 * Step 1 of dual-control claims (Support / Operations — car.manage):
 * Support reviews evidence and either rejects or recommends a payout for Finance approval.
 * Support NEVER credits wallets directly!
 */
moveAdminRoutes.post("/admin/car/move/claims/:id/review", requirePermission("car.manage"), async (c) => {
  if (!(await hasTable("move_claims"))) return c.json({ error: "migration_pending" }, 503);
  const claimId = c.req.param("id") as string;
  const admin = c.get("user");
  const environment = await getPlatformEnvironment();
  const parsed = z.object({
    decision: z.enum(["approve_for_finance", "reject"]),
    recommendedPayoutAmount: z.number().int().min(0).max(50_000_000).default(0),
    resolutionNote: z.string().trim().min(3).max(500),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const nextStatus = parsed.data.decision === "approve_for_finance" ? "approved_for_finance" : "rejected";
  const res = await db.execute({
    sql: `UPDATE move_claims
          SET status = ?, approved_payout_amount = ?, resolution_note = ?,
              reviewed_by = ?, reviewed_at = datetime('now'),
              resolved_at = CASE WHEN ? = 'rejected' THEN datetime('now') ELSE NULL END,
              updated_at = datetime('now')
          WHERE id = ? AND environment = ? AND status IN ('open', 'under_review')`,
    args: [nextStatus, parsed.data.decision === "approve_for_finance" ? parsed.data.recommendedPayoutAmount : 0, parsed.data.resolutionNote, admin.sub, nextStatus, claimId, environment],
  });
  if (res.rowsAffected === 0) return c.json({ error: "not_found", message: "Claim not found or already reviewed." }, 404);
  await logActivity({ actor: admin, action: "move.claim.review", entityType: "move_claim", entityId: claimId, summary: `Support reviewed Move claim (${nextStatus})`, after: parsed.data, ip: clientIp(c) });
  return c.json({ ok: true, status: nextStatus });
});

/**
 * Step 2 of dual-control claims (Finance — payments.manage):
 * Independent finance approver (MUST differ from reviewed_by) approves & credits customer wallet atomically.
 */
moveAdminRoutes.post("/admin/car/move/claims/:id/finance-approve", requirePermission("payments.manage"), async (c) => {
  if (!(await hasTable("move_claims"))) return c.json({ error: "migration_pending" }, 503);
  const claimId = c.req.param("id") as string;
  const financeAdmin = c.get("user");
  const environment = (await getPlatformEnvironment()) === "sandbox" ? "sandbox" : "live";
  const parsed = z.object({
    payoutAmount: z.number().int().min(0).max(50_000_000).optional(),
    note: z.string().trim().min(3).max(500).optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const claim = (await db.execute({
    sql: `SELECT mc.*, mb.customer_id FROM move_claims mc JOIN move_bookings mb ON mb.order_id = mc.order_id
          WHERE mc.id = ? AND mc.environment = ?`,
    args: [claimId, environment],
  })).rows[0] as Row | undefined;
  if (!claim) return c.json({ error: "not_found" }, 404);
  if (claim.status !== "approved_for_finance") {
    return c.json({ error: "invalid_status", message: "Claim must be reviewed by Support before Finance approval." }, 409);
  }
  if (claim.reviewed_by && String(claim.reviewed_by) === financeAdmin.sub) {
    return c.json({ error: "separation_of_duties", message: "Independent Finance approval is required — the reviewer cannot self-approve a payout." }, 403);
  }

  const amount = parsed.data.payoutAmount ?? Number(claim.approved_payout_amount ?? 0);
  const customerId = String(claim.customer_id);
  const orderId = String(claim.order_id);
  const balCol = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";

  const [collectedRes, refundedRes] = await Promise.all([
    db.execute({ sql: "SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful'", args: [orderId] }),
    db.execute({ sql: "SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE order_id = ? AND type = 'refund' AND status = 'successful'", args: [orderId] }),
  ]);
  const collected = Number((collectedRes.rows[0] as Row | undefined)?.total ?? 0);
  const alreadyRefunded = Number((refundedRes.rows[0] as Row | undefined)?.total ?? 0);
  const remainingEscrow = Math.max(0, collected - alreadyRefunded);
  if (amount > 0 && collected > 0 && amount > remainingEscrow) {
    return c.json({
      error: "payout_exceeds_escrow",
      remaining_escrow: remainingEscrow,
      message: `Claim payout cannot exceed remaining collected order escrow (UGX ${remainingEscrow.toLocaleString("en-UG")}).`,
    }, 409);
  }

  const hasTravelCharge = amount > 0 && (await hasTable("travel_charges"))
    && (await db.execute({ sql: "SELECT 1 FROM travel_charges WHERE order_id = ?", args: [orderId] })).rows.length > 0;

  await executeBatch([
    {
      sql: `UPDATE move_claims
            SET status = 'resolved', approved_payout_amount = ?,
                resolution_note = COALESCE(?, resolution_note),
                finance_approved_by = ?, finance_approved_at = datetime('now'),
                resolved_at = datetime('now'), updated_at = datetime('now')
            WHERE id = ? AND status = 'approved_for_finance'`,
      args: [amount, parsed.data.note ?? null, financeAdmin.sub, claimId],
    },
    requireChangedRow,
    ...(amount > 0 ? [
      {
        sql: `INSERT INTO payments (id, order_id, type, provider, provider_ref, amount, currency, status)
              VALUES (?, ?, 'refund', 'wallet', ?, ?, 'UGX', 'successful')`,
        args: [newId("pay"), orderId, `move-claim:${claimId}`, amount],
      },
      ...(!hasTravelCharge ? [
        {
          sql: `UPDATE users SET ${balCol} = ${balCol} + ?, updated_at = datetime('now') WHERE id = ?`,
          args: [amount, customerId],
        },
        requireChangedRow,
        {
          sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, note, actor_id, environment)
                SELECT ?, id, 'refund', ?, ${balCol}, ?, ?, ?, ? FROM users WHERE id = ?`,
          args: [newId("wl"), customerId, amount, orderId, `Move claim compensation (${claimId})`, financeAdmin.sub, environment, customerId],
        },
      ] : []),
    ] : []),
  ]);

  await logMoveEvent(orderId, environment, "claim_resolved", financeAdmin.sub, "admin", `Finance approved Move claim payout of UGX ${amount.toLocaleString("en-UG")}`, { claimId, amount });
  await logActivity({ actor: financeAdmin, action: "move.claim.finance_approve", entityType: "move_claim", entityId: claimId, summary: `Finance approved Move claim payout UGX ${amount.toLocaleString("en-UG")}`, after: { amount, note: parsed.data.note }, ip: clientIp(c) });
  return c.json({ ok: true, status: "resolved", payoutAmount: amount });
});
