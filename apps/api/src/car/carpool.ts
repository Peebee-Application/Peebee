import { buildTripStops, carpoolDayBounds, kampalaCarpoolDate, resolveVerifiedTripStops, type CarpoolSeatHold, type RideshareStop } from "@peebee/shared";
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { newId } from "../lib/ids.js";
import { notifyUser } from "../lib/webpush.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getCarSettings, getPlatformEnvironment } from "../lib/settings.js";
import { createOrderFromInput } from "../orders/routes.js";
import { cancelCustomerOrder } from "../orders/time-fees.js";
import { toDbTime } from "./scheduled.js";
import { resolveShares } from "./service.js";

type Row = Record<string, unknown>;

const RECOVERY_PATTERNS = [
  /^\/v1\/car\/carpool\/my-(seats|trips)$/,
  /^\/v1\/car\/carpool\/trips\/[^/]+\/status$/,
  /^\/v1\/car\/carpool\/trips\/[^/]+\/stops\/[^/]+\/arrive$/,
  /^\/v1\/car\/carpool\/trips\/[^/]+\/passengers\/[^/]+\/(cancel|no-show)$/,
];

/** Carpool: a driver publishes a trip, passengers book seats. Closed until an admin switches it on (existing trips/holds remain recoverable). */
export const carpoolRoutes = new Hono();
carpoolRoutes.use("/car/carpool/*", requireAuth);
carpoolRoutes.use("/car/carpool/*", async (c, next) => {
  if (!(await hasTable("car_bookings")) || !(await hasTable("carpool_trips"))) return c.json({ error: "carpool_unavailable", message: "Carpool isn't ready yet." }, 503);
  const settings = await getCarSettings();
  const isRecovery = RECOVERY_PATTERNS.some((re) => re.test(c.req.path));
  if (!settings.enabled || (!settings.carpool.enabled && !isRecovery)) {
    return c.json({ error: "carpool_disabled", message: "Carpool isn't available right now." }, 403);
  }
  await next();
});

const fromDb = (ts: string) => new Date(`${ts.replace(" ", "T")}Z`);

/** Estimate travel duration in minutes from straight-line distance plus optional stop dwell (minimum 45 min). */
export function estimateTripDurationMinutes(distanceKm: number | null | undefined, stopCount = 0): number {
  const km = Number(distanceKm ?? 0);
  const stops = Number.isFinite(stopCount) && stopCount > 0 ? Math.floor(stopCount) : 0;
  const dwellMin = stops * 5;
  if (!Number.isFinite(km) || km <= 0) return 60 + dwellMin;
  return Math.max(45, Math.round((km / 45) * 60) + dwellMin);
}

/** Conflict window includes travel duration plus a 30-minute turnover buffer (minimum 90 min). */
export function tripConflictDurationMinutes(distanceKm: number | null | undefined, explicitDurationMin?: number | null): number {
  const base = explicitDurationMin != null && Number.isFinite(Number(explicitDurationMin)) && Number(explicitDurationMin) > 0
    ? Number(explicitDurationMin)
    : estimateTripDurationMinutes(distanceKm);
  return Math.max(90, base + 30);
}

/** Verified total vehicle seat capacity (preferring actual per-vehicle seat_capacity over category default). */
export function effectiveVehicleSeatCapacity(vehicleSeatCapacity: unknown, categorySeats: unknown): number | null {
  const v = vehicleSeatCapacity == null ? NaN : Number(vehicleSeatCapacity);
  if (Number.isFinite(v) && v > 1) return Math.floor(v);
  const c = categorySeats == null ? NaN : Number(categorySeats);
  if (Number.isFinite(c) && c > 1) return Math.floor(c);
  return null;
}

/** Check if a driver permit expiry string is valid at targetMs (and now). */
export function isPermitValidAt(licenceExpiry: unknown, targetMs: number, requireLicence: boolean): boolean {
  const raw = licenceExpiry == null ? "" : String(licenceExpiry).trim();
  if (!raw) return !requireLicence;
  const isoDay = raw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) return false;
  const expiryMs = Date.parse(`${isoDay}T23:59:59Z`);
  if (!Number.isFinite(expiryMs)) return false;
  return expiryMs >= Date.now() && expiryMs >= targetMs;
}

/** Check if a vehicle insurance expiry string (and independent verification + doc evidence when required) is valid at targetMs (and now). */
export function isInsuranceValidAt(
  insuranceExpiry: unknown,
  targetMs: number,
  requireInsurance: boolean,
  insuranceVerifiedAt?: unknown,
  insuranceDocKey?: unknown,
): boolean {
  const raw = insuranceExpiry == null ? "" : String(insuranceExpiry).trim();
  if (!raw) return !requireInsurance;
  if (requireInsurance && (!insuranceVerifiedAt || !String(insuranceVerifiedAt).trim())) return false;
  if (requireInsurance && insuranceDocKey !== undefined && (!insuranceDocKey || !String(insuranceDocKey).trim())) return false;
  const isoDay = raw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) return false;
  const expiryMs = Date.parse(`${isoDay}T23:59:59Z`);
  if (!Number.isFinite(expiryMs)) return false;
  return expiryMs >= Date.now() && expiryMs >= targetMs;
}

/** SQL fragment asserting a date column (YYYY-MM-DD) is valid at targetTimeExpr (and now). */
export function dateExpiryValidSql(colExpr: string, targetTimeExpr: string, required: boolean): string {
  const validFormat = `length(trim(${colExpr})) >= 10 AND datetime(substr(trim(${colExpr}), 1, 10) || ' 23:59:59') >= ${targetTimeExpr} AND datetime(substr(trim(${colExpr}), 1, 10) || ' 23:59:59') >= datetime('now')`;
  if (required) {
    return `(${colExpr} IS NOT NULL AND trim(${colExpr}) != '' AND ${validFormat})`;
  }
  return `(${colExpr} IS NULL OR trim(${colExpr}) = '' OR (${validFormat}))`;
}

/** SQL fragment asserting a driver's permit is valid at targetTimeExpr (and now). */
export function licenceExpiryValidSql(partnerAlias: string, targetTimeExpr: string, requireLicence: boolean): string {
  return dateExpiryValidSql(`${partnerAlias}.licence_expiry`, targetTimeExpr, requireLicence);
}

/**
 * Unified eligibility SQL for a carpool_trips alias:
 * - Approved driver with valid permit at departure
 * - Approved passenger vehicle with verified per-vehicle capacity >= seats_total + 1 (driver seat)
 * - Valid vehicle insurance at departure (when present or required by Admin)
 * - Active same-environment vehicle assignment
 * - No active trip disruption in progress
 */
export async function eligibleTripSql(tripAlias: string): Promise<string> {
  const { kyc } = await getCarSettings();
  const [hasAssignEnv, hasVehicleSeatCap, hasVehicleIns, hasVehicleInsVerified, hasVehicleInsDoc, hasDisruptionStatus] = await Promise.all([
    hasColumn("vehicle_assignments", "environment"),
    hasColumn("vehicles", "seat_capacity"),
    hasColumn("vehicles", "insurance_expiry"),
    hasColumn("vehicles", "insurance_verified_at"),
    hasColumn("vehicles", "insurance_doc_key"),
    hasColumn("carpool_trips", "disruption_status"),
  ]);
  const assignEnvClause = hasAssignEnv ? `AND va.environment = ${tripAlias}.environment` : "";
  const capExpr = hasVehicleSeatCap ? "COALESCE(v.seat_capacity, cat.seats)" : "cat.seats";
  const permitClause = licenceExpiryValidSql("cp", `datetime(${tripAlias}.depart_at)`, kyc.driverLicenceRequired);
  // RS2R-01: Fail closed in live mode if vehicle insurance is required but schema columns are missing.
  const insSchemaReady = !kyc.vehicleInsuranceRequired || (hasVehicleIns && hasVehicleInsVerified);
  const insVerifiedClause = hasVehicleInsVerified && kyc.vehicleInsuranceRequired
    ? `AND v.insurance_verified_at IS NOT NULL${hasVehicleInsDoc ? " AND v.insurance_doc_key IS NOT NULL AND trim(v.insurance_doc_key) != ''" : ""}`
    : "";
  const insClause = !insSchemaReady
    ? "AND 1 = 0"
    : hasVehicleIns
      ? `AND ${dateExpiryValidSql("v.insurance_expiry", `datetime(${tripAlias}.depart_at)`, !!kyc.vehicleInsuranceRequired)} ${insVerifiedClause}`
      : "";
  const disruptionClause = hasDisruptionStatus ? `AND (${tripAlias}.disruption_status IS NULL OR ${tripAlias}.disruption_status = 'none')` : "";
  return `(${disruptionClause ? `${tripAlias}.disruption_status = 'none' AND ` : ""}(${tripAlias}.environment = 'sandbox' OR EXISTS(
    SELECT 1 FROM car_partners cp
    JOIN vehicles v ON v.id = ${tripAlias}.vehicle_id AND v.status = 'approved'
    JOIN vehicle_categories cat ON cat.id = v.category_id AND cat.kind = 'passenger'
    JOIN vehicle_assignments va ON va.driver_id = cp.user_id AND va.vehicle_id = v.id AND va.status = 'active' ${assignEnvClause}
    WHERE cp.user_id = ${tripAlias}.driver_id AND cp.driver_status = 'approved'
      AND ${capExpr} IS NOT NULL AND ${capExpr} > 1 AND ${tripAlias}.seats_total <= (${capExpr} - 1)
      AND ${permitClause} ${insClause}
  )))`;
}

/** Unified SQL clause ensuring a trip linked to a recurring route is only bookable/visible while that route is live. */
export async function routeLiveSql(tripAlias: string): Promise<string> {
  if (!(await hasTable("rideshare_routes")) || !(await hasColumn("carpool_trips", "route_id"))) return "1 = 1";
  return `(${tripAlias}.route_id IS NULL OR EXISTS(SELECT 1 FROM rideshare_routes rr WHERE rr.id = ${tripAlias}.route_id AND rr.status = 'live'))`;
}

/** Build atomic 30-minute schedule slot lock statements for a driver & vehicle to prevent concurrent double-booking. */
export async function buildScheduleSlotStatements(input: {
  tripId: string;
  environment: string;
  driverId: string;
  vehicleId: string;
  departAt: Date;
  distanceKm: number;
  durationMin?: number | null;
}) {
  if (!(await hasTable("carpool_schedule_slots"))) return [];
  const startMs = input.departAt.getTime();
  const conflictMin = tripConflictDurationMinutes(input.distanceKm, input.durationMin);
  const endMs = startMs + conflictMin * 60_000;
  const bucketMs = 30 * 60_000;
  const firstBucket = Math.floor(startMs / bucketMs);
  const lastBucket = Math.floor((endMs - 1) / bucketMs);
  const startsDb = toDbTime(new Date(startMs));
  const endsDb = toDbTime(new Date(endMs));
  const stmts = [];
  for (let b = firstBucket; b <= lastBucket; b += 1) {
    stmts.push({
      sql: "INSERT INTO carpool_schedule_slots (slot_key, resource_type, resource_id, environment, trip_id, starts_at, ends_at) VALUES (?, 'driver', ?, ?, ?, ?, ?)",
      args: [`${input.environment}:drv:${input.driverId}:${b}`, input.driverId, input.environment, input.tripId, startsDb, endsDb],
    });
    stmts.push({
      sql: "INSERT INTO carpool_schedule_slots (slot_key, resource_type, resource_id, environment, trip_id, starts_at, ends_at) VALUES (?, 'vehicle', ?, ?, ?, ?, ?)",
      args: [`${input.environment}:veh:${input.vehicleId}:${b}`, input.vehicleId, input.environment, input.tripId, startsDb, endsDb],
    });
  }
  return stmts;
}

/** Release schedule slot locks when a trip is cancelled or completed. */
export async function releaseTripScheduleSlots(tripId: string): Promise<void> {
  if (!(await hasTable("carpool_schedule_slots"))) return;
  await db.execute({ sql: "DELETE FROM carpool_schedule_slots WHERE trip_id = ?", args: [tripId] }).catch(() => undefined);
}

/** Unified travel/time overlap check across all active carpool trips for the same driver OR same vehicle. */
export async function hasTripScheduleConflict(input: {
  environment: string;
  driverId: string;
  vehicleId: string;
  departAt: Date;
  distanceKm: number;
  durationMin?: number | null;
  excludeTripId?: string;
  excludeRouteId?: string;
}): Promise<boolean> {
  const hasDur = await hasColumn("carpool_trips", "estimated_duration_min");
  const hasRouteId = input.excludeRouteId ? await hasColumn("carpool_trips", "route_id") : false;
  const startMs = input.departAt.getTime();
  const windowMs = tripConflictDurationMinutes(input.distanceKm, input.durationMin) * 60_000;
  const endMs = startMs + windowMs;
  const candidates = (await db.execute({
    sql: `SELECT id, depart_at, distance_km${hasDur ? ", estimated_duration_min" : ""} FROM carpool_trips
          WHERE environment = ? AND (driver_id = ? OR vehicle_id = ?) AND status IN ('open', 'full', 'departed')
            ${input.excludeTripId ? "AND id != ?" : ""}
            ${hasRouteId && input.excludeRouteId ? "AND (route_id IS NULL OR route_id != ?)" : ""}
            AND depart_at >= ? AND depart_at <= ?`,
    args: [
      input.environment,
      input.driverId,
      input.vehicleId,
      ...(input.excludeTripId ? [input.excludeTripId] : []),
      ...(hasRouteId && input.excludeRouteId ? [input.excludeRouteId] : []),
      toDbTime(new Date(startMs - 12 * 3_600_000)),
      toDbTime(new Date(endMs + 12 * 3_600_000)),
    ],
  })).rows as Row[];
  for (const row of candidates) {
    const otherStart = fromDb(String(row.depart_at)).getTime();
    const otherEnd = otherStart + tripConflictDurationMinutes(Number(row.distance_km ?? 0), hasDur ? (row.estimated_duration_min as number | null) : null) * 60_000;
    if (startMs < otherEnd && otherStart < endMs) return true;
  }

  // Also check cross-service overlap with active scheduled Car bookings for the same driver or vehicle.
  const vipReady = await hasTable("vip_reservations");
  if (vipReady) {
    const reserved = await db.execute({
      sql: `SELECT 1 FROM vip_reservations v JOIN orders o ON o.id = v.order_id AND o.rider_id = v.driver_id
            WHERE v.environment = ? AND (v.driver_id = ? OR v.vehicle_id = ?) AND o.stage NOT IN ('Cancelled','Settle')
              AND (o.stage IN ('Deliver','Arrived','PickedUp','Handover') OR (v.reserve_from < ? AND v.reserve_until > ?)) LIMIT 1`,
      args: [input.environment, input.driverId, input.vehicleId, new Date(endMs).toISOString(), new Date(startMs).toISOString()],
    });
    if (reserved.rows.length > 0) return true;
  }
  if (await hasColumn("car_bookings", "scheduled_for")) {
    const schedBookings = (await db.execute({
      sql: `SELECT cb.scheduled_for FROM car_bookings cb JOIN orders o ON o.id = cb.order_id
            WHERE cb.environment = ? AND (cb.driver_id = ? OR cb.vehicle_id = ?)
              AND cb.scheduled_for IS NOT NULL AND o.stage NOT IN ('Cancelled', 'Settle')
              ${vipReady ? "AND NOT EXISTS (SELECT 1 FROM vip_reservations r WHERE r.order_id = cb.order_id)" : ""}
              AND cb.scheduled_for >= ? AND cb.scheduled_for <= ?`,
      args: [
        input.environment,
        input.driverId,
        input.vehicleId,
        toDbTime(new Date(startMs - 4 * 3_600_000)),
        toDbTime(new Date(endMs + 4 * 3_600_000)),
      ],
    })).rows as Row[];
    for (const row of schedBookings) {
      const otherStart = fromDb(String(row.scheduled_for)).getTime();
      const otherEnd = otherStart + 90 * 60_000;
      if (startMs < otherEnd && otherStart < endMs) return true;
    }
  }

  // Also check cross-service overlap with active/approved Self-drive rentals on the same vehicle.
  if (await hasTable("rentals")) {
    const rentalOverlap = (await db.execute({
      sql: `SELECT 1 FROM rentals
            WHERE environment = ? AND vehicle_id = ? AND status IN ('approved', 'active')
              AND starts_at < ? AND ends_at > ? LIMIT 1`,
      args: [input.environment, input.vehicleId, toDbTime(new Date(endMs)), toDbTime(new Date(startMs))],
    })).rows;
    if (rentalOverlap.length > 0) return true;
  }

  // Also check authoritative carpool_schedule_slots lock table directly.
  if (await hasTable("carpool_schedule_slots")) {
    const slotOverlap = (await db.execute({
      sql: `SELECT 1 FROM carpool_schedule_slots
            WHERE environment = ?
              AND ((resource_type = 'driver' AND resource_id = ?) OR (resource_type = 'vehicle' AND resource_id = ?))
              ${input.excludeTripId ? "AND trip_id != ?" : ""}
              ${hasRouteId && input.excludeRouteId ? "AND trip_id NOT IN (SELECT id FROM carpool_trips WHERE route_id = ?)" : ""}
              AND starts_at < ? AND ends_at > ? LIMIT 1`,
      args: [
        input.environment,
        input.driverId,
        input.vehicleId,
        ...(input.excludeTripId ? [input.excludeTripId] : []),
        ...(hasRouteId && input.excludeRouteId ? [input.excludeRouteId] : []),
        toDbTime(new Date(endMs)),
        toDbTime(new Date(startMs)),
      ],
    })).rows;
    if (slotOverlap.length > 0) return true;
  }

  return false;
}

/** Parse raw stop list (strings or structured stop objects) safely. */
export function parseRawStops(json: unknown): Array<string | { id?: string; label: string; lat?: number; lng?: number }> {
  try {
    const v = JSON.parse(String(json ?? "[]"));
    if (!Array.isArray(v)) return [];
    return v.filter((item) => typeof item === "string" || (item && typeof item === "object" && typeof (item as { label?: unknown }).label === "string"));
  } catch {
    return [];
  }
}

/** Resolve the ordered, coordinate-backed stop list for a specific carpool trip. */
export async function resolveTripStops(trip: Row): Promise<RideshareStop[]> {
  let rawStops = parseRawStops(trip.stops_json);
  if (rawStops.length === 0 && trip.route_id && (await hasTable("rideshare_routes"))) {
    const routeRow = (await db.execute({ sql: "SELECT stops_json FROM rideshare_routes WHERE id = ?", args: [String(trip.route_id)] })).rows[0] as Row | undefined;
    if (routeRow) rawStops = parseRawStops(routeRow.stops_json);
  }
  return buildTripStops({
    originLabel: String(trip.origin_label),
    originLat: Number(trip.origin_lat),
    originLng: Number(trip.origin_lng),
    destLabel: String(trip.dest_label),
    destLat: Number(trip.dest_lat),
    destLng: Number(trip.dest_lng),
    rawStops,
  });
}

/**
 * Bind generic order lifecycle actions (deliver, arrived, picked-up, handover, settle)
 * to the scheduled RideShare trip state, Admin-configured lead window, and driver eligibility.
 * Returns { ok: true } immediately for non-RideShare orders.
 */
export async function assertCarpoolOrderStageAllowed(
  order: Row,
  action: "deliver" | "arrived" | "picked_up" | "handover" | "settle",
): Promise<{ ok: true; isCarpool?: boolean; seatId?: string; tripId?: string } | { ok: false; status: 403 | 409; error: string; message: string }> {
  if (!(await hasTable("carpool_seats")) || !(await hasTable("carpool_trips"))) return { ok: true, isCarpool: false };
  const row = (await db.execute({
    sql: `SELECT cs.id AS seat_id, cs.trip_id, cs.status AS seat_status, t.status AS trip_status,
                 t.depart_at, t.environment AS trip_env, t.driver_id, t.vehicle_id,
                 EXISTS(SELECT 1 FROM payments p WHERE p.order_id = cs.order_id AND p.type = 'collection' AND p.status = 'successful') AS paid
          FROM carpool_seats cs JOIN carpool_trips t ON t.id = cs.trip_id
          WHERE cs.order_id = ? LIMIT 1`,
    args: [String(order.id)],
  })).rows[0] as Row | undefined;
  if (!row) return { ok: true, isCarpool: false };

  const tripStatus = String(row.trip_status);
  const seatStatus = String(row.seat_status);
  if (seatStatus !== "booked") {
    return { ok: false, status: 409, error: "seat_not_active", message: "This seat booking is no longer active." };
  }
  if (tripStatus === "cancelled") {
    return { ok: false, status: 409, error: "trip_cancelled", message: "This RideShare trip was cancelled." };
  }
  if (Number(row.paid) !== 1) {
    return { ok: false, status: 409, error: "payment_required", message: "Passenger payment must be confirmed before starting this RideShare seat." };
  }

  const { carpool } = await getCarSettings();
  const leadMin = carpool.boardingLeadMinutes ?? 60;
  const departMs = fromDb(String(row.depart_at)).getTime();

  if (action === "deliver" || action === "arrived" || action === "picked_up") {
    if (tripStatus === "completed") {
      return { ok: false, status: 409, error: "trip_completed", message: "This RideShare trip is already completed." };
    }
    if (departMs - Date.now() > leadMin * 60_000) {
      return {
        ok: false,
        status: 409,
        error: "too_early",
        message: `Boarding and pickup actions open ${leadMin} minutes before the scheduled departure time.`,
      };
    }
    if (String(row.trip_env) === "live") {
      const eligibleSql = await eligibleTripSql("t");
      const eligible = await db.execute({
        sql: `SELECT 1 FROM carpool_trips t WHERE t.id = ? AND ${eligibleSql}`,
        args: [String(row.trip_id)],
      });
      if (!eligible.rows.length) {
        return { ok: false, status: 403, error: "driver_not_eligible", message: "Driver permit, vehicle approval, or assignment is no longer valid for this trip." };
      }
    }
  } else if (action === "handover") {
    if (tripStatus !== "departed") {
      return {
        ok: false,
        status: 409,
        error: "trip_not_departed",
        message: "The RideShare trip must be marked departed before completing passenger drop-off.",
      };
    }
  } else if (action === "settle") {
    if (tripStatus !== "departed" && tripStatus !== "completed") {
      return {
        ok: false,
        status: 409,
        error: "trip_not_departed",
        message: "Cannot settle a RideShare seat before the scheduled trip has departed.",
      };
    }
  }

  return { ok: true, isCarpool: true, seatId: String(row.seat_id), tripId: String(row.trip_id) };
}

/** Sync per-seat boarding_status and custody timestamps when generic order stages advance. */
export async function onCarpoolOrderStageChanged(orderId: string, stage: "PickedUp" | "Settle"): Promise<void> {
  if (!(await hasTable("carpool_seats")) || !(await hasColumn("carpool_seats", "boarding_status"))) return;
  const next = stage === "PickedUp" ? "boarded" : "completed";
  const hasBoardedAt = await hasColumn("carpool_seats", "boarded_at");
  const hasDroppedAt = await hasColumn("carpool_seats", "dropped_off_at");
  const tsClause = stage === "PickedUp"
    ? (hasBoardedAt ? ", boarded_at = COALESCE(boarded_at, datetime('now'))" : "")
    : (hasDroppedAt ? ", dropped_off_at = COALESCE(dropped_off_at, datetime('now'))" : "");
  await db.execute({
    sql: `UPDATE carpool_seats SET boarding_status = ?${tsClause} WHERE order_id = ? AND status = 'booked'`,
    args: [next, orderId],
  }).catch(() => undefined);
}

/** Check if an order belongs to a RideShare seat booking. */
export async function getCarpoolSeatForOrder(orderId: string): Promise<Row | undefined> {
  if (!(await hasTable("carpool_seats"))) return undefined;
  return (await db.execute({
    sql: "SELECT cs.*, t.status AS trip_status, t.driver_id, t.depart_at, t.environment AS trip_env FROM carpool_seats cs JOIN carpool_trips t ON t.id = cs.trip_id WHERE cs.order_id = ? LIMIT 1",
    args: [orderId],
  })).rows[0] as Row | undefined;
}

/**
 * Atomically cancel a single passenger's RideShare seat booking (driver disruption or admin support),
 * refunding any collected payment to the passenger's wallet without charging a cancellation fee,
 * marking the seat cancelled, and releasing capacity on the trip.
 */
export async function cancelCarpoolPassengerBooking(opts: {
  tripId: string;
  orderId: string;
  actorId: string;
  actorRole: "driver" | "admin";
  reason?: string;
  environment: "live" | "sandbox";
}): Promise<{ ok: true; refunded: boolean } | { ok: false; status: 404 | 409; error: string; message: string }> {
  const seat = (await db.execute({
    sql: `SELECT cs.id, cs.trip_id, cs.order_id, cs.passenger_id, cs.seats, cs.status AS seat_status,
                 t.driver_id, t.environment AS trip_env, t.origin_label, t.dest_label
          FROM carpool_seats cs JOIN carpool_trips t ON t.id = cs.trip_id
          WHERE cs.trip_id = ? AND cs.order_id = ? AND t.environment = ? LIMIT 1`,
    args: [opts.tripId, opts.orderId, opts.environment],
  })).rows[0] as Row | undefined;
  if (!seat) return { ok: false, status: 404, error: "not_found", message: "Seat booking not found on this trip." };
  if (opts.actorRole === "driver" && String(seat.driver_id) !== opts.actorId) {
    return { ok: false, status: 404, error: "not_found", message: "Seat booking not found on this trip." };
  }
  const order = (await db.execute({ sql: "SELECT * FROM orders WHERE id = ? AND environment = ?", args: [opts.orderId, opts.environment] })).rows[0] as Row | undefined;
  if (!order) return { ok: false, status: 404, error: "not_found", message: "Order not found." };
  if (["PickedUp", "Handover", "Settle"].includes(String(order.stage))) {
    return { ok: false, status: 409, error: "already_boarded", message: "This passenger has already boarded or completed the trip." };
  }

  const paidBefore = (await db.execute({
    sql: "SELECT 1 FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful' LIMIT 1",
    args: [opts.orderId],
  })).rows.length > 0;

  const isNoShow = !!opts.reason?.toLowerCase().includes("no-show");
  const note = opts.reason?.trim()
    ? `RideShare seat cancelled by ${opts.actorRole}: ${opts.reason.trim()}`
    : `RideShare seat cancelled by ${opts.actorRole} — payment returned to passenger wallet`;
  const cancelRes = await cancelCustomerOrder(order, opts.actorId, 0, { eventNote: note, waiveFee: !isNoShow });
  if (cancelRes.error) {
    return { ok: false, status: 409, error: "cannot_cancel", message: cancelRes.error };
  }

  const [hasBoarding, hasReason, hasRefundStatus] = await Promise.all([
    hasColumn("carpool_seats", "boarding_status"),
    hasColumn("carpool_seats", "disruption_reason"),
    hasColumn("carpool_seats", "refund_status"),
  ]);
  const nextBoarding = opts.reason?.toLowerCase().includes("no-show") ? "no_show" : "cancelled";
  const nextRefund = paidBefore ? "refunded" : "none";
  const extraSet = [
    hasBoarding ? "boarding_status = ?" : null,
    hasReason ? "disruption_reason = ?" : null,
    hasRefundStatus ? "refund_status = ?" : null,
  ].filter(Boolean).join(", ");
  const extraArgs = [
    ...(hasBoarding ? [nextBoarding] : []),
    ...(hasReason ? [opts.reason?.trim() || `${opts.actorRole}_cancelled`] : []),
    ...(hasRefundStatus ? [nextRefund] : []),
  ];

  try {
    await executeBatch([
      {
        sql: `UPDATE carpool_seats SET status = 'cancelled'${extraSet ? `, ${extraSet}` : ""} WHERE id = ? AND status = 'booked'`,
        args: [...extraArgs, String(seat.id)],
      },
      requireChangedRow,
      {
        sql: `UPDATE carpool_trips SET seats_taken = MAX(0, seats_taken - ?), status = CASE WHEN status = 'full' THEN 'open' ELSE status END, updated_at = datetime('now') WHERE id = ?`,
        args: [Number(seat.seats), opts.tripId],
      },
      requireChangedRow,
    ]);
  } catch {
    await releaseStaleSeats();
  }

  notifyUser(String(seat.passenger_id), {
    title: "Your RideShare seat was cancelled",
    body: paidBefore
      ? `Your ${seat.origin_label} → ${seat.dest_label} seat was cancelled and your payment was returned to your Peebee wallet.`
      : `Your ${seat.origin_label} → ${seat.dest_label} seat reservation was cancelled.`,
    url: `/orders/${opts.orderId}`,
    tag: `rideshare-cancel-${opts.orderId}`,
  }).catch(() => undefined);

  return { ok: true, refunded: paidBefore };
}

const DEMO_ROUTES = [
  { from: ["Entebbe City", 0.0612, 32.4637], to: ["Kampala", 0.3136, 32.5811], price: 15_000, driver: 1 },
  { from: ["Kampala", 0.3136, 32.5811], to: ["Entebbe City", 0.0612, 32.4637], price: 15_000, driver: 2 },
  { from: ["Kampala", 0.3136, 32.5811], to: ["Mukono", 0.3533, 32.7553], price: 10_000, driver: 4 },
  { from: ["Kampala", 0.3136, 32.5811], to: ["Jinja", 0.4244, 33.2042], price: 25_000, driver: 3 },
] as const;

const DEMO_NEARBY_DESTINATIONS = [
  { label: "City centre", lat: 0.05, lng: 0.02, price: 6_000, driver: 1 },
  { label: "Market district", lat: -0.04, lng: 0.06, price: 7_000, driver: 2 },
  { label: "Transit hub", lat: 0.07, lng: -0.03, price: 8_000, driver: 3 },
  { label: "Neighbouring town", lat: -0.06, lng: -0.06, price: 9_000, driver: 4 },
] as const;

const demoCoordinatePart = (value: number) => {
  const scaled = Math.round(value * 100);
  return `${scaled < 0 ? "n" : "p"}${String(Math.abs(scaled)).padStart(4, "0")}`;
};

/** Refresh shared, bookable sandbox trips without ever creating live listings. */
async function ensureDemoTrips(date: string | undefined, cutoffMinutes: number, near?: { lat: number; lng: number }): Promise<void> {
  const ready = (await db.execute({ sql: "SELECT 1 FROM vehicles WHERE id = 'demo-rideshare-car-1' LIMIT 1", args: [] })).rows.length > 0;
  if (!ready) return; // Migration 0088 can land after the code.
  const today = kampalaCarpoolDate();
  const days = date ? [date] : [today, kampalaCarpoolDate(new Date(Date.now() + 86_400_000)), kampalaCarpoolDate(new Date(Date.now() + 2 * 86_400_000))];
  const existing = new Set((await db.execute({
    sql: "SELECT id FROM carpool_trips WHERE id LIKE 'demo-rideshare-%' AND depart_at >= ? AND depart_at < ?",
    args: [toDbTime(carpoolDayBounds(days[0]!)!.start), toDbTime(carpoolDayBounds(days.at(-1)!)!.end)],
  })).rows.map((row) => String(row.id)));
  const statements = [];
  for (const day of days) {
    const dayTime = carpoolDayBounds(day)?.start.getTime() ?? NaN;
    if (!Number.isFinite(dayTime) || dayTime < Date.now() - 86_400_000 || dayTime > Date.now() + 14 * 86_400_000) continue;
    for (const route of DEMO_ROUTES) for (const hour of [6, 9, 13, 16]) {
      const departure = new Date(dayTime + hour * 3_600_000);
      if (departure.getTime() <= Date.now() + cutoffMinutes * 60_000) continue;
      const n = route.driver;
      const id = `demo-rideshare-${day}-${n}-${hour}`;
      if (existing.has(id)) continue;
      statements.push({
        sql: `INSERT OR IGNORE INTO carpool_trips
          (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng, distance_km, depart_at, seats_total, seat_price, environment)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 3, ?, 'sandbox')`,
        args: [id, `demo-rideshare-driver-${n}`, `demo-rideshare-car-${n}`, n === 3 ? "peebee-car-large" : "peebee-car-normal",
          route.from[0], route.from[1], route.from[2], route.to[0], route.to[1], route.to[2],
          haversineKm(route.from[1], route.from[2], route.to[1], route.to[2]), toDbTime(departure), route.price],
      });
    }
    if (near) {
      const originLat = Math.round(near.lat * 100) / 100;
      const originLng = Math.round(near.lng * 100) / 100;
      const locationKey = `${demoCoordinatePart(near.lat)}-${demoCoordinatePart(near.lng)}`;
      for (const [index, route] of DEMO_NEARBY_DESTINATIONS.entries()) for (const hour of [6, 9, 13, 16]) {
        const departure = new Date(dayTime + hour * 3_600_000);
        if (departure.getTime() <= Date.now() + cutoffMinutes * 60_000) continue;
        const id = `demo-rideshare-near-${day}-${locationKey}-${index}-${hour}`;
        if (existing.has(id)) continue;
        const destLat = originLat + route.lat;
        const destLng = originLng + route.lng;
        statements.push({
          sql: `INSERT OR IGNORE INTO carpool_trips
            (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng, distance_km, depart_at, seats_total, seat_price, environment)
            VALUES (?, ?, ?, ?, 'Nearby area', ?, ?, ?, ?, ?, ?, ?, 3, ?, 'sandbox')`,
          args: [id, `demo-rideshare-driver-${route.driver}`, `demo-rideshare-car-${route.driver}`, route.driver === 3 ? "peebee-car-large" : "peebee-car-normal",
            originLat, originLng, route.label, destLat, destLng, haversineKm(originLat, originLng, destLat, destLng), toDbTime(departure), route.price],
        });
      }
    }
  }
  if (statements.length) await executeBatch(statements);
}

/**
 * Gives back seats held by bookings that were cancelled, or never paid in
 * time. Run before listing and from the scheduled sweep, so seat counts stay
 * right without touching the order cancellation code.
 */
export async function releaseStaleSeats(): Promise<number> {
  if (!(await hasTable("carpool_trips"))) return 0;
  const { carpool } = await getCarSettings();
  // Unpaid and past the pay window: cancel the order (nothing was collected).
  const unpaid = await db.execute({
    sql: `SELECT cs.order_id FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id
          JOIN carpool_trips t ON t.id = cs.trip_id
          WHERE cs.status = 'booked' AND o.stage = 'Match'
            AND (cs.created_at <= datetime('now', ?) OR t.depart_at <= datetime('now'))
            AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status IN ('pending','unknown','successful'))`,
    args: [`-${carpool.payWithinMinutes} minutes`],
  });
  for (const row of unpaid.rows as Row[]) {
    try {
      await executeBatch([
        { sql: "UPDATE orders SET stage = 'Cancelled', updated_at = datetime('now') WHERE id = ? AND stage = 'Match' AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = orders.id AND p.status IN ('pending','unknown','successful'))", args: [String(row.order_id)] },
        requireChangedRow,
        { sql: "INSERT INTO order_events (id, order_id, stage, note) VALUES (?, ?, 'Cancelled', 'Seat released: not paid in time')", args: [newId("evt"), String(row.order_id)] },
      ]);
    } catch (error) {
      const stillUnpaid = (await db.execute({ sql: "SELECT 1 FROM orders WHERE id=? AND stage='Match' AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND p.status IN ('pending','unknown','successful'))", args: [String(row.order_id)] })).rows.length;
      if (stillUnpaid) throw error;
    }
  }
  const [hasBoarding, hasRefundStatus] = await Promise.all([
    hasColumn("carpool_seats", "boarding_status"),
    hasColumn("carpool_seats", "refund_status"),
  ]);
  const stale = await db.execute({
    sql: `SELECT cs.id, cs.trip_id, cs.seats,
                 EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='refund' AND p.status='successful') AS refunded
          FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id
          WHERE cs.status = 'booked' AND o.stage = 'Cancelled'
            AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown'))`,
    args: [],
  });
  let released = 0;
  for (const row of stale.rows as Row[]) {
    // Only the request that flips booked -> cancelled returns the seats.
    try {
      const seatSet = [
        "status='cancelled'",
        hasBoarding ? "boarding_status=CASE WHEN boarding_status='no_show' THEN 'no_show' ELSE 'cancelled' END" : null,
        hasRefundStatus ? (Number(row.refunded) === 1 ? "refund_status='refunded'" : "refund_status=refund_status") : null,
      ].filter(Boolean).join(",");
      await executeBatch([
        { sql: `UPDATE carpool_seats SET ${seatSet} WHERE id=? AND status='booked' AND EXISTS(SELECT 1 FROM orders o WHERE o.id=carpool_seats.order_id AND o.stage='Cancelled' AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown')))`, args: [String(row.id)] },
        requireChangedRow,
        { sql: `UPDATE carpool_trips SET seats_taken=MAX(0,seats_taken-?),status=CASE WHEN status='full' THEN 'open' ELSE status END,updated_at=datetime('now') WHERE id=?`, args: [Number(row.seats), String(row.trip_id)] },
        requireChangedRow,
      ]);
      released += Number(row.seats);
    } catch (error) {
      const stillReleasable = (await db.execute({ sql: "SELECT 1 FROM carpool_seats cs JOIN orders o ON o.id=cs.order_id WHERE cs.id=? AND cs.status='booked' AND o.stage='Cancelled' AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown'))", args: [String(row.id)] })).rows.length;
      if (stillReleasable) throw error;
    }
  }
  // RS2R-03: Reap any orphan schedule slot locks belonging to already cancelled or completed trips.
  if (await hasTable("carpool_schedule_slots")) {
    await db.execute({
      sql: "DELETE FROM carpool_schedule_slots WHERE trip_id IN (SELECT id FROM carpool_trips WHERE status IN ('cancelled', 'completed'))",
      args: [],
    }).catch(() => undefined);
  }
  return released;
}

// ---- Driver: publish and manage trips ---------------------------------------

const placeSchema = { label: z.string().trim().min(2).max(160), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) };
const publishSchema = z.object({
  originLabel: placeSchema.label,
  originLat: placeSchema.lat,
  originLng: placeSchema.lng,
  destLabel: placeSchema.label,
  destLat: placeSchema.lat,
  destLng: placeSchema.lng,
  departAt: z.string().max(40),
  seats: z.number().int().min(1).max(60),
  seatPrice: z.number().int().min(1).max(10_000_000),
  repeatWeeks: z.number().int().min(0).max(52).optional(),
  stops: z.array(z.union([
    z.string().trim().min(1).max(80),
    z.object({ label: z.string().trim().min(1).max(80), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  ])).max(8).optional(),
});

carpoolRoutes.post("/car/carpool/trips", async (c) => {
  const user = c.get("user");
  const parsed = publishSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const { carpool, kyc } = await getCarSettings();
  const environment = await getPlatformEnvironment();
  const [hasAssignEnv, hasVehicleSeatCap, hasVehicleIns, hasVehicleInsVerified, hasVehicleInsDoc] = await Promise.all([
    hasColumn("vehicle_assignments", "environment"),
    hasColumn("vehicles", "seat_capacity"),
    hasColumn("vehicles", "insurance_expiry"),
    hasColumn("vehicles", "insurance_verified_at"),
    hasColumn("vehicles", "insurance_doc_key"),
  ]);
  if (environment === "live" && kyc.vehicleInsuranceRequired && (!hasVehicleIns || !hasVehicleInsVerified)) {
    return c.json({ error: "migration_pending", message: "Vehicle insurance verification schema is not ready for live trips." }, 503);
  }

  const car = (
    await db.execute({
      sql: `SELECT v.id AS vehicle_id, v.category_id,
                   ${hasVehicleSeatCap ? "v.seat_capacity" : "NULL AS seat_capacity"},
                   ${hasVehicleIns ? "v.insurance_expiry" : "NULL AS insurance_expiry"},
                   ${hasVehicleInsVerified ? "v.insurance_verified_at" : "NULL AS insurance_verified_at"},
                   ${hasVehicleInsDoc ? "v.insurance_doc_key" : "NULL AS insurance_doc_key"},
                   cat.kind, cat.seats, p.licence_expiry FROM car_driver_state s
            JOIN car_partners p ON p.user_id = s.driver_id AND p.driver_status = 'approved'
            JOIN vehicles v ON v.id = s.vehicle_id AND v.status = 'approved'
            JOIN vehicle_categories cat ON cat.id = v.category_id
            JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.driver_id = s.driver_id AND a.status = 'active' ${hasAssignEnv ? "AND a.environment = ?" : ""}
            WHERE s.driver_id = ?`,
      args: hasAssignEnv ? [environment, user.sub] : [user.sub],
    })
  ).rows[0] as Row | undefined;
  if (!car) return c.json({ error: "no_vehicle", message: "You need an approved driver account with an assigned vehicle." }, 409);
  if (car.kind !== "passenger") return c.json({ error: "not_a_passenger_vehicle", message: "Carpool needs a passenger car." }, 409);
  const actualCap = effectiveVehicleSeatCapacity(car.seat_capacity, car.seats);
  if (actualCap == null) {
    return c.json({ error: "unknown_capacity", message: "This vehicle's passenger capacity must be configured before offering seats." }, 400);
  }
  const maxSeats = Math.max(0, actualCap - 1);
  if (d.seats > maxSeats) return c.json({ error: "too_many_seats", message: `This vehicle can offer up to ${maxSeats} seats (driver seat reserved).` }, 400);

  const first = new Date(d.departAt);
  if (Number.isNaN(first.getTime())) return c.json({ error: "invalid_time", message: "That departure time isn't valid." }, 400);
  if (first.getTime() < Date.now() + carpool.cutoffMinutes * 60000) return c.json({ error: "invalid_time", message: "Pick a departure time further ahead." }, 400);
  const repeat = d.repeatWeeks ?? 0;
  if (repeat > carpool.maxRepeatWeeks) return c.json({ error: "repeat_not_allowed", message: carpool.maxRepeatWeeks === 0 ? "Repeating trips isn't available." : `You can repeat a trip for up to ${carpool.maxRepeatWeeks} weeks.` }, 400);

  const lastDepMs = first.getTime() + repeat * 7 * 86400000;
  if (!isPermitValidAt(car.licence_expiry, lastDepMs, kyc.driverLicenceRequired)) {
    return c.json({ error: "licence_expired", message: "Your driving permit has expired or expires before the trip date. Renew it before publishing trips." }, 403);
  }
  if (!isInsuranceValidAt(car.insurance_expiry, lastDepMs, !!kyc.vehicleInsuranceRequired, hasVehicleInsVerified ? car.insurance_verified_at : null, hasVehicleInsDoc ? car.insurance_doc_key : undefined)) {
    return c.json({ error: "insurance_expired", message: "This vehicle's independently verified insurance is missing or expires before the trip date." }, 403);
  }

  // Validate intermediate stops: every stop must have verified coordinates (no straight-line fabricated pins).
  const verifiedStops = resolveVerifiedTripStops({
    originLabel: d.originLabel, originLat: d.originLat, originLng: d.originLng,
    destLabel: d.destLabel, destLat: d.destLat, destLng: d.destLng,
    rawStops: d.stops,
  });
  if (verifiedStops.invalidStops.length > 0) {
    return c.json({
      error: "unverified_stop_location",
      message: `Unverified stop location(s): ${verifiedStops.invalidStops.join(", ")}. Select a verified stop or provide exact coordinates.`,
    }, 400);
  }

  const distanceKm = haversineKm(d.originLat, d.originLng, d.destLat, d.destLng);
  const durationMin = estimateTripDurationMinutes(distanceKm);
  for (let week = 0; week <= repeat; week += 1) {
    const dep = new Date(first.getTime() + week * 7 * 86400000);
    if (await hasTripScheduleConflict({ environment, driverId: user.sub, vehicleId: String(car.vehicle_id), departAt: dep, distanceKm, durationMin })) {
      return c.json({ error: "schedule_conflict", message: "You or this vehicle already have another trip or booking scheduled near that time." }, 409);
    }
  }

  const [hasDur, hasStopsCol, hasFrozenCap] = await Promise.all([
    hasColumn("carpool_trips", "estimated_duration_min"),
    hasColumn("carpool_trips", "stops_json"),
    hasColumn("carpool_trips", "vehicle_seat_capacity"),
  ]);
  const frozenStops = JSON.stringify(verifiedStops.stops.slice(1, -1).map((s) => ({ id: s.id, label: s.label, lat: s.lat, lng: s.lng })));
  const extraCols = `${hasDur ? ", estimated_duration_min" : ""}${hasStopsCol ? ", stops_json" : ""}${hasFrozenCap ? ", vehicle_seat_capacity" : ""}`;
  const extraPlaceholders = `${hasDur ? ", ?" : ""}${hasStopsCol ? ", ?" : ""}${hasFrozenCap ? ", ?" : ""}`;
  const extraArgs = [...(hasDur ? [durationMin] : []), ...(hasStopsCol ? [frozenStops] : []), ...(hasFrozenCap ? [actualCap] : [])];

  const ids: string[] = [];
  const batchStmts = [];
  for (let week = 0; week <= repeat; week += 1) {
    const id = newId("cpt");
    ids.push(id);
    const dep = new Date(first.getTime() + week * 7 * 86400000);
    batchStmts.push({
      sql: `INSERT INTO carpool_trips (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng,
              distance_km, depart_at, seats_total, seat_price, environment${extraCols})
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${extraPlaceholders})`,
      args: [id, user.sub, String(car.vehicle_id), String(car.category_id), d.originLabel, d.originLat, d.originLng, d.destLabel, d.destLat, d.destLng,
        distanceKm, toDbTime(dep), d.seats, d.seatPrice, environment, ...extraArgs],
    });
    batchStmts.push(...(await buildScheduleSlotStatements({
      tripId: id,
      environment,
      driverId: user.sub,
      vehicleId: String(car.vehicle_id),
      departAt: dep,
      distanceKm,
      durationMin,
    })));
  }
  try {
    await executeBatch(batchStmts);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("UNIQUE") || msg.includes("PRIMARY KEY")) {
      return c.json({ error: "schedule_conflict", message: "You or this vehicle already have another trip reserved in that time slot." }, 409);
    }
    throw err;
  }
  return c.json({ ids }, 201);
});

/** The driver's upcoming trips with every booked or unresolved passenger on each. */
carpoolRoutes.get("/car/carpool/my-trips", async (c) => {
  const user = c.get("user");
  await releaseStaleSeats();
  const environment = await getPlatformEnvironment();
  const [hasBoarding, hasStopIds, hasReason, hasSeatTs, hasRefundStatus] = await Promise.all([
    hasColumn("carpool_seats", "boarding_status"),
    hasColumn("carpool_seats", "pickup_stop_id"),
    hasColumn("carpool_seats", "disruption_reason"),
    hasColumn("carpool_seats", "pickup_arrived_at"),
    hasColumn("carpool_seats", "refund_status"),
  ]);
  const trips = (await db.execute({
    sql: `SELECT * FROM carpool_trips
          WHERE driver_id = ? AND environment = ? AND (status IN ('open', 'full', 'departed') OR depart_at >= datetime('now', '-2 days'))
          ORDER BY CASE WHEN depart_at >= datetime('now') THEN 0 ELSE 1 END,
                   CASE WHEN depart_at >= datetime('now') THEN depart_at END ASC,
                   depart_at DESC, id ASC LIMIT 60`,
    args: [user.sub, environment],
  })).rows as Row[];
  const out = [];
  for (const t of trips) {
    const [seatsRes, stops] = await Promise.all([
      db.execute({
        sql: `SELECT cs.order_id, cs.seats, cs.amount, u.name, o.stage, o.rider_id, o.pickup_lat, o.pickup_lng, o.destination_lat, o.destination_lng,
                     o.pickup_address, o.destination_address, o.estimated_total,
                     ${hasBoarding ? "cs.boarding_status" : "'scheduled' AS boarding_status"},
                     ${hasStopIds ? "cs.pickup_stop_id, cs.dropoff_stop_id" : "NULL AS pickup_stop_id, NULL AS dropoff_stop_id"},
                     ${hasSeatTs ? "cs.pickup_arrived_at, cs.boarded_at, cs.dropped_off_at" : "NULL AS pickup_arrived_at, NULL AS boarded_at, NULL AS dropped_off_at"},
                     ${hasRefundStatus ? "cs.refund_status" : "'none' AS refund_status"},
                     ${hasReason ? "cs.disruption_reason" : "NULL AS disruption_reason"},
                     CASE WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown')) THEN 'pending'
                          WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='collection' AND p.status='successful') THEN 'paid'
                          ELSE 'unpaid' END AS payment_status
              FROM carpool_seats cs JOIN users u ON u.id = cs.passenger_id JOIN orders o ON o.id = cs.order_id
              WHERE cs.trip_id = ? AND cs.status = 'booked' AND o.environment = ?`,
        args: [String(t.id), environment],
      }),
      resolveTripStops(t),
    ]);
    const seats = seatsRes.rows as Row[];
    out.push({
      ...t,
      depart_at: fromDb(String(t.depart_at)).toISOString(),
      stops,
      passengers: seats.map((s) => ({ ...s, assigned: s.rider_id === user.sub })),
    });
  }
  return c.json({ trips: out });
});

/** Driver records physical arrival at an ordered stop (monotonic progression + GPS presence verification vs manual offline fallback). */
carpoolRoutes.post("/car/carpool/trips/:id/stops/:stopId/arrive", async (c) => {
  const tripId = c.req.param("id") as string;
  const stopId = c.req.param("stopId") as string;
  const user = c.get("user");
  const parsed = z.object({
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    accuracyMeters: z.number().min(0).max(50_000).optional(),
    offlineFallback: z.boolean().optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const environment = await getPlatformEnvironment();
  const { carpool } = await getCarSettings();
  const trip = (await db.execute({
    sql: "SELECT * FROM carpool_trips WHERE id = ? AND driver_id = ? AND environment = ?",
    args: [tripId, user.sub, environment],
  })).rows[0] as Row | undefined;
  if (!trip) return c.json({ error: "not_found" }, 404);
  if (["cancelled", "completed"].includes(String(trip.status))) {
    return c.json({ error: "invalid_status", message: `Trip is already ${trip.status}.` }, 409);
  }
  const leadMin = carpool.boardingLeadMinutes ?? 60;
  if (fromDb(String(trip.depart_at)).getTime() - Date.now() > leadMin * 60_000) {
    return c.json({ error: "too_early", message: `Stop arrival opens ${leadMin} minutes before scheduled departure.` }, 409);
  }
  const stops = await resolveTripStops(trip);
  const targetStop = stops.find((s) => s.id === stopId);
  if (!targetStop) return c.json({ error: "invalid_stop", message: "That stop is not on this trip." }, 400);
  // RS2-02: Enforce monotonic stop progression — cannot move backwards to an earlier stop.
  if (trip.current_stop_id) {
    const currentStop = stops.find((s) => s.id === String(trip.current_stop_id));
    if (currentStop && targetStop.order < currentStop.order) {
      return c.json({ error: "non_monotonic_stop", message: `Already past ${targetStop.label} (currently at ${currentStop.label}).` }, 409);
    }
  }
  // Intermediate/destination stop arrivals require the trip to have departed origin first (except origin stop itself).
  if (targetStop.order > 0 && String(trip.status) !== "departed") {
    return c.json({ error: "trip_not_departed", message: "Mark the trip departed from origin before recording arrival at downstream stops." }, 409);
  }

  // RS2-02 / RS2R-02: Distinguish GPS-verified presence (within radius AND acceptable accuracy) from manual offline fallback.
  const hasGps = parsed.data.lat != null && parsed.data.lng != null;
  const distanceMeters = hasGps ? Math.round(haversineKm(parsed.data.lat!, parsed.data.lng!, targetStop.lat, targetStop.lng) * 1000) : null;
  const accuracyMeters = parsed.data.accuracyMeters ?? null;
  const MAX_GPS_RADIUS_METERS = 2000;
  const MAX_GPS_ACCURACY_METERS = 250;
  if (hasGps && distanceMeters! > MAX_GPS_RADIUS_METERS && !parsed.data.offlineFallback) {
    return c.json({
      error: "stop_location_mismatch",
      message: `Your GPS location is ${distanceMeters}m from ${targetStop.label}. Move closer to the stop or confirm manual offline arrival.`,
      distanceMeters,
    }, 409);
  }
  if (hasGps && accuracyMeters != null && accuracyMeters > MAX_GPS_ACCURACY_METERS && !parsed.data.offlineFallback) {
    return c.json({
      error: "stop_gps_accuracy_low",
      message: `GPS accuracy is too low (${Math.round(accuracyMeters)}m). Wait for a clearer signal or confirm manual offline arrival.`,
      accuracyMeters: Math.round(accuracyMeters),
    }, 409);
  }
  const gpsQualityOk = hasGps && distanceMeters! <= MAX_GPS_RADIUS_METERS && (accuracyMeters == null || accuracyMeters <= MAX_GPS_ACCURACY_METERS);
  const evidenceSource: "gps_verified" | "manual_offline_fallback" = gpsQualityOk && !parsed.data.offlineFallback
    ? "gps_verified"
    : "manual_offline_fallback";

  const nowDb = toDbTime(new Date());
  const [hasStopCol, hasSeatArrived, hasStopEvents, hasEvidenceCol] = await Promise.all([
    hasColumn("carpool_trips", "current_stop_id"),
    hasColumn("carpool_seats", "pickup_arrived_at"),
    hasTable("carpool_stop_events"),
    hasColumn("carpool_stop_events", "evidence_source"),
  ]);
  const stmts = [];
  if (hasStopCol) {
    stmts.push({
      sql: "UPDATE carpool_trips SET current_stop_id = ?, current_stop_arrived_at = ?, updated_at = datetime('now') WHERE id = ? AND driver_id = ? AND environment = ?",
      args: [targetStop.id, nowDb, tripId, user.sub, environment],
    });
  }
  if (hasSeatArrived) {
    stmts.push({
      sql: `UPDATE carpool_seats SET pickup_arrived_at = COALESCE(pickup_arrived_at, ?)
            WHERE trip_id = ? AND status = 'booked' AND (pickup_stop_id = ? ${targetStop.id === "origin" ? "OR pickup_stop_id IS NULL" : ""})`,
      args: [nowDb, tripId, targetStop.id],
    });
  }
  if (hasStopEvents) {
    if (hasEvidenceCol) {
      stmts.push({
        sql: "INSERT INTO carpool_stop_events (id, trip_id, stop_id, stop_order, stop_label, event_type, lat, lng, actor_id, environment, evidence_source, distance_meters) VALUES (?, ?, ?, ?, ?, 'arrived', ?, ?, ?, ?, ?, ?)",
        args: [newId("cse"), tripId, targetStop.id, targetStop.order, targetStop.label, hasGps ? parsed.data.lat! : null, hasGps ? parsed.data.lng! : null, user.sub, environment, evidenceSource, distanceMeters],
      });
    } else {
      stmts.push({
        sql: "INSERT INTO carpool_stop_events (id, trip_id, stop_id, stop_order, stop_label, event_type, lat, lng, actor_id, environment) VALUES (?, ?, ?, ?, ?, 'arrived', ?, ?, ?, ?)",
        args: [newId("cse"), tripId, targetStop.id, targetStop.order, targetStop.label, hasGps ? parsed.data.lat! : null, hasGps ? parsed.data.lng! : null, user.sub, environment],
      });
    }
  }
  if (stmts.length > 0) await executeBatch(stmts);

  // Notify passengers waiting at this pickup stop.
  const waitingPassengers = (await db.execute({
    sql: `SELECT DISTINCT passenger_id, order_id FROM carpool_seats
          WHERE trip_id = ? AND status = 'booked' AND (pickup_stop_id = ? ${targetStop.id === "origin" ? "OR pickup_stop_id IS NULL" : ""})`,
    args: [tripId, targetStop.id],
  })).rows as Row[];
  for (const p of waitingPassengers) {
    notifyUser(String(p.passenger_id), {
      title: `Driver arrived at ${targetStop.label}`,
      body: "Please head to the pick-up point to board your RideShare trip.",
      url: `/orders/${String(p.order_id)}`,
      tag: `rideshare-stop-arrived-${tripId}-${targetStop.id}`,
    }).catch(() => undefined);
  }

  return c.json({ ok: true, stopId: targetStop.id, arrivedAt: fromDb(nowDb).toISOString(), evidenceSource, distanceMeters });
});

/** Driver cancels a single passenger booking on their trip with full atomic refund (no detaching into generic matching). */
carpoolRoutes.post("/car/carpool/trips/:id/passengers/:orderId/cancel", async (c) => {
  const tripId = c.req.param("id") as string;
  const orderId = c.req.param("orderId") as string;
  const user = c.get("user");
  const parsed = z.object({ reason: z.string().trim().max(240).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const environment = await getPlatformEnvironment();
  const res = await cancelCarpoolPassengerBooking({
    tripId,
    orderId,
    actorId: user.sub,
    actorRole: "driver",
    reason: parsed.data.reason,
    environment,
  });
  if (!res.ok) return c.json({ error: res.error, message: res.message }, res.status);
  return c.json({ ok: true, refunded: res.refunded });
});

/** Driver marks an unboarded passenger as a verified no-show ONLY after stop arrival + Admin no-show grace window. */
carpoolRoutes.post("/car/carpool/trips/:id/passengers/:orderId/no-show", async (c) => {
  const tripId = c.req.param("id") as string;
  const orderId = c.req.param("orderId") as string;
  const user = c.get("user");
  const parsed = z.object({ reason: z.string().trim().max(240).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const environment = await getPlatformEnvironment();
  const { carpool } = await getCarSettings();
  const trip = (await db.execute({ sql: "SELECT * FROM carpool_trips WHERE id = ? AND driver_id = ? AND environment = ?", args: [tripId, user.sub, environment] })).rows[0] as Row | undefined;
  if (!trip) return c.json({ error: "not_found" }, 404);

  const [hasStopIds, hasPickupArrived] = await Promise.all([
    hasColumn("carpool_seats", "pickup_stop_id"),
    hasColumn("carpool_seats", "pickup_arrived_at"),
  ]);
  const seat = (await db.execute({
    sql: `SELECT id${hasStopIds ? ", pickup_stop_id" : ""}${hasPickupArrived ? ", pickup_arrived_at" : ""}
          FROM carpool_seats WHERE trip_id = ? AND order_id = ? AND status = 'booked' LIMIT 1`,
    args: [tripId, orderId],
  })).rows[0] as Row | undefined;
  if (!seat) return c.json({ error: "not_found", message: "Active seat booking not found." }, 404);

  const graceMin = carpool.noShowGraceMinutes ?? 10;
  const pickupArrivedAt = seat.pickup_arrived_at ? String(seat.pickup_arrived_at) : null;

  // RS2-02 / RS2R-02: Require actual stop-specific arrival before ALL no-shows (including origin) + full wait grace period.
  let arrivalEvidence: "gps_verified" | "manual_offline_fallback" | "unknown" = "unknown";
  if (hasPickupArrived) {
    if (!pickupArrivedAt) {
      return c.json({ error: "stop_not_arrived", message: "Record arrival at this passenger's pickup stop before marking a no-show." }, 409);
    }
    const elapsedMs = Date.now() - fromDb(pickupArrivedAt).getTime();
    if (elapsedMs < graceMin * 60_000) {
      const waitLeft = Math.ceil((graceMin * 60_000 - elapsedMs) / 60_000);
      return c.json({ error: "grace_period_active", message: `Wait ${waitLeft} more minute${waitLeft === 1 ? "" : "s"} at this stop before recording a no-show.` }, 409);
    }
    if ((await hasTable("carpool_stop_events")) && (await hasColumn("carpool_stop_events", "evidence_source"))) {
      const stopIdForSeat = hasStopIds && seat.pickup_stop_id ? String(seat.pickup_stop_id) : "origin";
      const evRow = (await db.execute({
        sql: "SELECT evidence_source FROM carpool_stop_events WHERE trip_id = ? AND stop_id = ? AND event_type = 'arrived' ORDER BY created_at DESC LIMIT 1",
        args: [tripId, stopIdForSeat],
      })).rows[0] as Row | undefined;
      if (evRow?.evidence_source === "gps_verified" || evRow?.evidence_source === "manual_offline_fallback") {
        arrivalEvidence = evRow.evidence_source;
      }
      if (arrivalEvidence === "manual_offline_fallback" && (!parsed.data.reason || parsed.data.reason.trim().length < 5)) {
        return c.json({
          error: "manual_evidence_reason_required",
          message: "Because stop arrival was recorded offline without verified GPS, provide a brief reason before marking a no-show.",
        }, 409);
      }
    }
  } else if (Date.now() < fromDb(String(trip.depart_at)).getTime() + graceMin * 60_000) {
    return c.json({ error: "too_early", message: `You can only record a no-show at least ${graceMin} minutes after scheduled departure.` }, 409);
  }

  const res = await cancelCarpoolPassengerBooking({
    tripId,
    orderId,
    actorId: user.sub,
    actorRole: "driver",
    reason: parsed.data.reason || "Passenger no-show at pickup stop",
    environment,
  });
  if (!res.ok) return c.json({ error: res.error, message: res.message }, res.status);
  return c.json({ ok: true, refunded: res.refunded, arrivalEvidence });
});

carpoolRoutes.post("/car/carpool/trips/:id/status", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({ status: z.enum(["departed", "completed", "cancelled"]) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const environment = await getPlatformEnvironment();
  const { carpool } = await getCarSettings();
  await releaseStaleSeats();
  const trip = (await db.execute({ sql: "SELECT * FROM carpool_trips WHERE id = ? AND driver_id = ? AND environment = ?", args: [id, user.sub, environment] })).rows[0] as Row | undefined;
  if (!trip) return c.json({ error: "not_found" }, 404);
  const next = parsed.data.status;
  const allowed: Record<string, string[]> = { open: ["departed", "cancelled"], full: ["departed", "cancelled"], departed: ["completed"] };
  if (!(allowed[String(trip.status)] ?? []).includes(next)) return c.json({ error: "invalid_status", message: `A ${trip.status} trip can't be marked ${next}.` }, 409);
  if (next === "cancelled" && Number(trip.seats_taken) > 0) return c.json({ error: "has_passengers", message: "Passengers have booked this trip — cancel individual seats with refund or contact Peebee support." }, 409);

  // Admin-configured early departure tolerance (replaces fixed 3h constant).
  const earlyMinutes = carpool.departureEarlyMinutes ?? 60;
  if (next === "departed" && fromDb(String(trip.depart_at)).getTime() - Date.now() > earlyMinutes * 60_000) {
    return c.json({ error: "too_early", message: `You can only mark this trip departed within ${earlyMinutes} minutes of its scheduled departure time.` }, 409);
  }
  if (next === "departed" && environment === "live") {
    const eligibleSql = await eligibleTripSql("t");
    const eligible = await db.execute({ sql: `SELECT 1 FROM carpool_trips t WHERE t.id = ? AND ${eligibleSql}`, args: [id] });
    if (!eligible.rows.length) {
      return c.json({ error: "driver_not_eligible", message: "Your driving permit, vehicle approval, or assignment is no longer valid for this trip." }, 403);
    }
  }

  // Keep trip and individual booking states separate. No transition can race a new reservation,
  // an unresolved payment, OR an unassigned/detached paid passenger.
  const pendingPayment = "EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown'))";
  const departureGate = `NOT EXISTS(SELECT 1 FROM carpool_seats cs JOIN orders o ON o.id=cs.order_id WHERE cs.trip_id=carpool_trips.id AND (${pendingPayment} OR (cs.status='booked' AND (o.rider_id IS NULL OR o.rider_id != carpool_trips.driver_id OR o.stage IN ('Create','Match','Fund') OR NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='collection' AND p.status='successful')))))`;
  const completeGate = `NOT EXISTS(SELECT 1 FROM carpool_seats cs JOIN orders o ON o.id=cs.order_id WHERE cs.trip_id=carpool_trips.id AND (${pendingPayment} OR (cs.status='booked' AND o.stage NOT IN ('Settle','Cancelled'))))`;
  const gate = next === "cancelled" ? "seats_taken=0" : next === "departed" ? departureGate : completeGate;
  const hasCancelReason = next === "cancelled" && (await hasColumn("carpool_trips", "cancel_reason"));
  const updated = await db.execute({
    sql: `UPDATE carpool_trips SET status = ?${hasCancelReason ? ", cancel_reason = 'driver_cancelled'" : ""}, updated_at = datetime('now')
          WHERE id = ? AND driver_id = ? AND environment = ? AND status = ? AND ${gate}`,
    args: [next, id, user.sub, environment, String(trip.status)],
  });
  if (!updated.rowsAffected) {
    return c.json({
      error: "trip_unresolved",
      message: next === "completed"
        ? "Finish or resolve each passenger booking and payment before closing the trip."
        : next === "departed"
          ? "Resolve unpaid, pending, or unassigned passenger bookings before departing. Refresh the trip to see their status."
          : "The trip changed. Refresh and try again.",
    }, 409);
  }
  if (next === "cancelled" || next === "completed") {
    await releaseTripScheduleSlots(id);
  }
  return c.json({ ok: true });
});

// ---- Passenger: search and book ---------------------------------------------------

carpoolRoutes.get("/car/carpool/trips", async (c) => {
  const q = z.object({
    nearLat: z.coerce.number().min(-90).max(90).optional(),
    nearLng: z.coerce.number().min(-180).max(180).optional(),
    nearLabel: z.string().trim().max(120).optional(),
    fromLat: z.coerce.number().min(-90).max(90).optional(),
    fromLng: z.coerce.number().min(-180).max(180).optional(),
    toLat: z.coerce.number().min(-90).max(90).optional(),
    toLng: z.coerce.number().min(-180).max(180).optional(),
    date: z.string().max(10).optional(),
  }).refine((data) => (data.nearLat === undefined) === (data.nearLng === undefined), { path: ["nearLat"] })
    .refine((data) => (data.fromLat === undefined) === (data.fromLng === undefined), { path: ["fromLat"] })
    .refine((data) => (data.toLat === undefined) === (data.toLng === undefined), { path: ["toLat"] })
    .refine((data) => data.nearLat !== undefined || (data.fromLat !== undefined && data.toLat !== undefined), { path: ["nearLat"] })
    .refine((data) => data.nearLat !== undefined || (data.fromLat !== undefined && data.fromLng !== undefined && data.toLat !== undefined && data.toLng !== undefined), { path: ["fromLat"] })
    .safeParse(c.req.query());
  if (!q.success) return c.json({ error: "invalid_query" }, 400);
  const { carpool } = await getCarSettings();
  await releaseStaleSeats();
  const environment = await getPlatformEnvironment();
  const bounds = q.data.date ? carpoolDayBounds(q.data.date) : null;
  if (q.data.date && !bounds) return c.json({ error: "invalid_date" }, 400);
  const nearbySearch = q.data.nearLat !== undefined && q.data.nearLng !== undefined;
  if (environment === "sandbox") await ensureDemoTrips(q.data.date, carpool.cutoffMinutes, nearbySearch ? { lat: q.data.nearLat!, lng: q.data.nearLng! } : undefined);

  const from = bounds ? toDbTime(bounds.start) : toDbTime(new Date(Date.now() + carpool.cutoffMinutes * 60000));
  const to = bounds ? toDbTime(bounds.end) : "9999-12-31 00:00:00";
  const originLat = q.data.nearLat ?? q.data.fromLat!, originLng = q.data.nearLng ?? q.data.fromLng!;
  const latitudeSpan = carpool.matchRadiusKm / 110;
  const longitudeSpan = (lat: number) => Math.min(180, latitudeSpan / Math.max(.000001, Math.cos(Math.min(90, Math.abs(lat) + latitudeSpan) * Math.PI / 180)));
  const boundsSql = (latCol: string, lngCol: string) => `ABS(${latCol}-?)<=? AND (ABS(${lngCol}-?)<=? OR ABS(${lngCol}-?)>=360-?)`;
  const boundingArgs = (lat: number, lng: number) => [lat, latitudeSpan, lng, longitudeSpan(lat), lng, longitudeSpan(lat)];
  const destinationFilter = q.data.toLat !== undefined && q.data.toLng !== undefined;
  const [eligibleSql, liveRouteClause] = await Promise.all([eligibleTripSql("t"), routeLiveSql("t")]);

  const rows = (await db.execute({
    sql: `SELECT t.*, u.name AS driver_name, v.make, v.model, v.colour, cat.name AS category_name
          FROM carpool_trips t JOIN users u ON u.id = t.driver_id JOIN vehicles v ON v.id = t.vehicle_id JOIN vehicle_categories cat ON cat.id = t.category_id
          WHERE t.status = 'open' AND t.seats_taken < t.seats_total AND t.environment = ?
            AND t.depart_at >= datetime('now', ?) AND t.depart_at >= ? AND t.depart_at < ?
            AND ${eligibleSql} AND ${liveRouteClause}
            AND ${boundsSql("t.origin_lat", "t.origin_lng")}
            ${destinationFilter ? "AND " + boundsSql("t.dest_lat", "t.dest_lng") : ""}
          ORDER BY t.depart_at ASC LIMIT 300`,
    args: [environment, `+${carpool.cutoffMinutes} minutes`, from, to, ...boundingArgs(originLat, originLng), ...(destinationFilter ? boundingArgs(q.data.toLat!, q.data.toLng!) : [])],
  })).rows as Row[];
  const trips = rows
    .filter((t) => {
      const nearOrigin = nearbySearch
        ? haversineKm(q.data.nearLat!, q.data.nearLng!, Number(t.origin_lat), Number(t.origin_lng)) <= carpool.matchRadiusKm
        : haversineKm(q.data.fromLat!, q.data.fromLng!, Number(t.origin_lat), Number(t.origin_lng)) <= carpool.matchRadiusKm;
      const nearDestination = q.data.toLat === undefined || q.data.toLng === undefined ||
        haversineKm(q.data.toLat, q.data.toLng, Number(t.dest_lat), Number(t.dest_lng)) <= carpool.matchRadiusKm;
      return nearOrigin && nearDestination;
    })
    .map((t) => ({
      id: t.id,
      driverName: String(t.driver_name).replace(/\s*\(Demo\)$/i, ""),
      vehicle: [t.colour, t.make, t.model].filter(Boolean).join(" ") || t.category_name,
      originLabel: String(t.id).startsWith("demo-rideshare-near-") && q.data.nearLabel ? `Near ${q.data.nearLabel.replace(/[\u0000-\u001f]/g, " ").slice(0, 100)}` : t.origin_label,
      destLabel: t.dest_label,
      departAt: fromDb(String(t.depart_at)).toISOString(),
      seatsLeft: Number(t.seats_total) - Number(t.seats_taken),
      seatPrice: Number(t.seat_price),
    }));
  return c.json({ trips, maxSeatsPerBooking: carpool.maxSeatsPerBooking });
});

carpoolRoutes.get("/car/carpool/my-seats", async (c) => {
  const user = c.get("user");
  const orderId = c.req.query("orderId");
  const { carpool } = await getCarSettings();
  await releaseStaleSeats();
  const rows = (await db.execute({
    sql: `SELECT cs.order_id, cs.trip_id, cs.seats, cs.amount, cs.created_at,
                 o.stage, o.pickup_address, o.destination_address, t.origin_label, t.dest_label, t.depart_at, t.status AS trip_status,
                 EXISTS(SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status IN ('pending','unknown')) AS payment_pending,
                 EXISTS(SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.type='collection' AND p.status = 'successful') AS payment_paid
          FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id JOIN carpool_trips t ON t.id = cs.trip_id
          WHERE cs.passenger_id = ? AND o.customer_id = ? AND t.environment = ? AND o.environment=t.environment
            ${orderId ? "AND cs.order_id = ?" : "AND cs.status='booked' AND o.stage NOT IN ('Cancelled','Settle')"}
          ORDER BY cs.created_at DESC LIMIT 12`,
    args: [user.sub, user.sub, await getPlatformEnvironment(), ...(orderId ? [orderId] : [])],
  })).rows as Row[];
  const holds: CarpoolSeatHold[] = rows.map((row) => ({
    orderId: String(row.order_id), tripId: String(row.trip_id), seats: Number(row.seats), amount: Number(row.amount),
    seatPrice: Math.round(Number(row.amount) / Number(row.seats)),
    originLabel: String(row.pickup_address || row.origin_label), destLabel: String(row.destination_address || row.dest_label),
    departAt: fromDb(String(row.depart_at)).toISOString(),
    payBy: new Date(Math.min(fromDb(String(row.created_at)).getTime() + carpool.payWithinMinutes * 60_000,
      fromDb(String(row.depart_at)).getTime())).toISOString(),
    status: row.stage === "Cancelled" ? "cancelled" : Number(row.payment_paid) === 1 ? "paid"
      : Number(row.payment_pending) === 1 || row.stage === "Fund" ? "payment_pending"
      : "awaiting_payment",
  }));
  return c.json({ holds });
});

carpoolRoutes.post("/car/carpool/trips/:id/seats", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({
    seats: z.number().int().min(1).max(20),
    nearLabel: z.string().trim().max(100).optional(),
    pickupLabel: z.string().trim().max(100).optional(),
    dropoffLabel: z.string().trim().max(100).optional(),
    pickupStopId: z.string().trim().max(100).optional(),
    dropoffStopId: z.string().trim().max(100).optional(),
    expectedSeatPrice: z.number().int().positive().optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const { seats } = parsed.data;
  const { carpool } = await getCarSettings();
  if (seats > carpool.maxSeatsPerBooking) return c.json({ error: "too_many_seats", message: `You can book up to ${carpool.maxSeatsPerBooking} seats at a time.` }, 400);

  const trip = (await db.execute({ sql: "SELECT * FROM carpool_trips WHERE id = ?", args: [id] })).rows[0] as Row | undefined;
  if (!trip) return c.json({ error: "not_found" }, 404);
  if (trip.environment !== await getPlatformEnvironment()) return c.json({ error: "not_available" }, 404);
  if (trip.driver_id === user.sub) return c.json({ error: "own_trip", message: "You can't book a seat on your own trip." }, 409);

  // Validate pickup & drop-off against THIS trip's ordered, coordinate-backed stops.
  const isDemoNear = trip.environment === "sandbox" && id.startsWith("demo-rideshare-near-");
  const tripStops = await resolveTripStops(trip);
  const findStop = (stopId?: string, label?: string): RideshareStop | undefined => {
    if (stopId) {
      const byId = tripStops.find((s) => s.id === stopId);
      if (byId) return byId;
    }
    if (label) {
      const norm = label.replace(/[\u0000-\u001f]/g, " ").trim().toLowerCase();
      return tripStops.find((s) => s.label.toLowerCase() === norm);
    }
    return undefined;
  };

  let pickupStop = tripStops[0]!;
  let dropoffStop = tripStops[tripStops.length - 1]!;
  const requestedPickupLabel = (parsed.data.pickupLabel || parsed.data.nearLabel)?.replace(/[\u0000-\u001f]/g, " ").trim();
  const requestedDropoffLabel = parsed.data.dropoffLabel?.replace(/[\u0000-\u001f]/g, " ").trim();

  if (parsed.data.pickupStopId || (requestedPickupLabel && !isDemoNear)) {
    const matched = findStop(parsed.data.pickupStopId, requestedPickupLabel);
    if (!matched) {
      return c.json({ error: "invalid_stop", message: "The selected pick-up point is not a valid stop on this trip." }, 400);
    }
    pickupStop = matched;
  }
  if (parsed.data.dropoffStopId || requestedDropoffLabel) {
    const matched = findStop(parsed.data.dropoffStopId, requestedDropoffLabel);
    if (!matched) {
      return c.json({ error: "invalid_stop", message: "The selected drop-off point is not a valid stop on this trip." }, 400);
    }
    dropoffStop = matched;
  }
  if (pickupStop.order >= dropoffStop.order) {
    return c.json({ error: "invalid_stop_order", message: "Pick-up stop must come before drop-off stop along this route." }, 400);
  }

  const originLabel = isDemoNear && requestedPickupLabel ? `Near ${requestedPickupLabel}` : pickupStop.label;
  const destLabel = dropoffStop.label;

  await releaseStaleSeats();
  const hasStopCols = await hasColumn("carpool_seats", "pickup_stop_id");
  const activeHold = async () => {
    const previous = (await db.execute({
      sql: `SELECT o.*, cs.seats AS held_seats, cs.amount AS held_amount${hasStopCols ? ", cs.pickup_stop_id, cs.dropoff_stop_id" : ""}
            FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id
            WHERE cs.trip_id = ? AND cs.passenger_id = ? AND cs.status = 'booked' AND o.environment = ? AND o.stage NOT IN ('Cancelled','Settle')
            ORDER BY cs.created_at DESC LIMIT 1`,
      args: [id, user.sub, String(trip.environment)],
    })).rows[0] as Row | undefined;
    if (!previous) return null;
    if (Number(previous.held_seats) !== seats) {
      return c.json({ error: "seats_already_held", message: "Resume or cancel your current seat hold before changing the number of seats.", existingOrderId: String(previous.id) }, 409);
    }
    // Check intent parity: price, pickup, dropoff must match the existing hold; never silently swallow changed intent.
    const heldUnitPrice = Math.round(Number(previous.held_amount) / Number(previous.held_seats));
    const priceChanged = parsed.data.expectedSeatPrice != null && parsed.data.expectedSeatPrice !== heldUnitPrice;
    const pickupChanged = String(previous.pickup_address ?? "").toLowerCase() !== originLabel.toLowerCase();
    const dropoffChanged = String(previous.destination_address ?? "").toLowerCase() !== destLabel.toLowerCase();
    const stopIdChanged = hasStopCols && (
      (parsed.data.pickupStopId && previous.pickup_stop_id && String(previous.pickup_stop_id) !== pickupStop.id) ||
      (parsed.data.dropoffStopId && previous.dropoff_stop_id && String(previous.dropoff_stop_id) !== dropoffStop.id)
    );
    if (priceChanged || pickupChanged || dropoffChanged || stopIdChanged) {
      return c.json({
        error: "booking_intent_changed",
        message: "You already have a seat hold on this trip with different details. Resume or cancel your current hold before changing stops or fare.",
        existingOrderId: String(previous.id),
      }, 409);
    }
    const { held_seats: _heldSeats, held_amount: _heldAmount, pickup_stop_id: _pStop, dropoff_stop_id: _dStop, ...order } = previous;
    return c.json({ order, repeated: true });
  };
  const previous = await activeHold();
  if (previous) return previous;
  if (parsed.data.expectedSeatPrice != null && parsed.data.expectedSeatPrice !== Number(trip.seat_price)) {
    return c.json({ error: "fare_changed", message: "The fare changed. Review the new price before booking." }, 409);
  }

  const environment = trip.environment === "sandbox" ? "sandbox" : "live";
  const amount = Number(trip.seat_price) * seats;
  const [eligibleSql, liveRouteClause] = await Promise.all([eligibleTripSql("carpool_trips"), routeLiveSql("carpool_trips")]);
  const available = () => db.execute({
    sql: `SELECT id FROM carpool_trips WHERE id=? AND environment=? AND status='open' AND seats_taken+?<=seats_total AND depart_at>datetime('now',?) AND seat_price=? AND ${eligibleSql} AND ${liveRouteClause}`,
    args: [id, environment, seats, `+${carpool.cutoffMinutes} minutes`, Number(trip.seat_price)],
  });
  if (!(await available()).rows.length) return c.json({ error: "not_available", message: "Those seats aren't available any more." }, 409);

  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([environment, id, user.sub]))))).map((n) => n.toString(16).padStart(2, "0")).join("");
  const listId = "list_carpool_" + hash;
  let orderId: string | undefined;
  const cancelUnattached = async (staleOnly: boolean) => {
    const condition = staleOnly ? "AND created_at<=datetime('now','-2 minutes')" : "AND id=?";
    await db.execute({ sql: `UPDATE orders SET stage='Cancelled',updated_at=datetime('now') WHERE list_id=? AND customer_id=? AND environment=? AND stage='Scheduled' ${condition} AND NOT EXISTS(SELECT 1 FROM carpool_seats cs WHERE cs.order_id=orders.id) AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND p.status IN ('pending','unknown','successful'))`, args: [listId, user.sub, environment, ...(staleOnly ? [] : [orderId!])] });
  };
  try {
    await db.execute({ sql: "INSERT OR IGNORE INTO lists(id,customer_id,title,status,environment) VALUES(?,?,?,'draft',?)", args: [listId, user.sub, `Carpool: ${originLabel} → ${destLabel}`, environment] });
    await cancelUnattached(true);
    const afterClaim = await activeHold();
    if (afterClaim) return afterClaim;
    const response = await createOrderFromInput(c, {
      listId,
      type: "parcel",
      isRide: true,
      pickupAddress: originLabel,
      pickupLat: pickupStop.lat,
      pickupLng: pickupStop.lng,
      destinationAddress: destLabel,
      destinationLat: dropoffStop.lat,
      destinationLng: dropoffStop.lng,
      paymentRail: "escrow",
    }, { fare: amount, matchingMode: "first_to_claim", allowConcurrent: true, deferredMatching: true });
    if (response.status !== 201) {
      const repeated = await activeHold();
      if (repeated) return repeated;
      if (response.status === 409) {
        const body = await response.clone().json().catch(() => ({})) as { error?: string };
        if (body.error === "active_order") return c.json({ error: "booking_in_progress", message: "Your seat reservation is being prepared. Please retry in a moment." }, 409);
      }
      return response;
    }
    const order = ((await response.clone().json()) as { order: Row }).order;
    orderId = String(order.id);
    const vehicle = (await db.execute({ sql: "SELECT owner_id FROM vehicles WHERE id=?", args: [String(trip.vehicle_id)] })).rows[0] as Row | undefined;
    const category = (await db.execute({ sql: "SELECT * FROM vehicle_categories WHERE id=?", args: [String(trip.category_id)] })).rows[0] as Row | undefined;
    const hasTermsSnap = await hasColumn("carpool_seats", "terms_snapshot_json");
    const { shares: defaultShares } = await getCarSettings();
    const shares = resolveShares(category, defaultShares);
    const termsSnapshot = JSON.stringify({
      unitPrice: Number(trip.seat_price),
      seats,
      total: amount,
      pickupStop,
      dropoffStop,
      vehicleId: String(trip.vehicle_id),
      vehicleSeatCapacity: trip.vehicle_seat_capacity ?? null,
      shares,
      capturedAt: new Date().toISOString(),
    });
    const seatCols = ["id", "trip_id", "order_id", "passenger_id", "seats", "amount", ...(hasStopCols ? ["pickup_stop_id", "dropoff_stop_id"] : []), ...(hasTermsSnap ? ["terms_snapshot_json"] : [])];
    const seatInsertSql = `INSERT INTO carpool_seats(${seatCols.join(",")}) VALUES(${seatCols.map(() => "?").join(",")})`;
    const seatInsertArgs = [newId("cps"), id, orderId, user.sub, seats, amount, ...(hasStopCols ? [pickupStop.id, dropoffStop.id] : []), ...(hasTermsSnap ? [termsSnapshot] : [])];

    await executeBatch([
      {
        sql: `UPDATE carpool_trips SET seats_taken=seats_taken+?,status=CASE WHEN seats_taken+?>=seats_total THEN 'full' ELSE status END,updated_at=datetime('now')
              WHERE id=? AND environment=? AND status='open' AND seats_taken+?<=seats_total AND depart_at>datetime('now',?) AND seat_price=? AND ${eligibleSql} AND ${liveRouteClause}
                AND NOT EXISTS(SELECT 1 FROM carpool_seats cs JOIN orders o ON o.id=cs.order_id WHERE cs.trip_id=carpool_trips.id AND cs.passenger_id=? AND cs.status='booked' AND o.stage NOT IN ('Cancelled','Settle'))`,
        args: [seats, seats, id, environment, seats, `+${carpool.cutoffMinutes} minutes`, Number(trip.seat_price), user.sub],
      },
      requireChangedRow,
      { sql: "UPDATE orders SET rider_id=?,stage='Match',updated_at=datetime('now') WHERE id=? AND list_id=? AND environment=? AND customer_id=? AND stage='Scheduled' AND rider_id IS NULL", args: [String(trip.driver_id), orderId, listId, environment, user.sub] },
      requireChangedRow,
      { sql: "INSERT INTO car_bookings(id,order_id,customer_id,category_id,vehicle_id,owner_id,driver_id,environment) VALUES(?,?,?,?,?,?,?,?)", args: [newId("cbk"), orderId, user.sub, String(trip.category_id), String(trip.vehicle_id), (vehicle?.owner_id as string | undefined) ?? null, String(trip.driver_id), environment] },
      { sql: seatInsertSql, args: seatInsertArgs },
      { sql: "UPDATE chat_messages SET rider_id=? WHERE order_id=? AND rider_id IS NULL", args: [String(trip.driver_id), orderId] },
      { sql: "INSERT INTO order_events(id,order_id,stage,note,actor_id) VALUES(?,?,'Match',?,?)", args: [newId("evt"), orderId, `Booked ${seats} seat${seats === 1 ? "" : "s"} on a carpool trip`, user.sub] },
    ]);
    return c.json({ order: { ...order, rider_id: trip.driver_id, stage: "Match" } }, 201);
  } catch (error) {
    const repeated = await activeHold();
    if (repeated) return repeated;
    if (orderId) await cancelUnattached(false);
    if (!(await available()).rows.length) return c.json({ error: "not_available", message: "Those seats aren't available any more." }, 409);
    console.error("Carpool booking failed:", error);
    return c.json({ error: "booking_failed", message: "Couldn't book those seats. Please try again." }, 500);
  }
});
