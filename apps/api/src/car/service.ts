import { visibleInWorld } from "../practice/people.js";
import { roundFare } from "@peebee/shared";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getCarSettings, getPlatformEnvironment, type CarShares } from "../lib/settings.js";
import { creditProviderWorkWallet, debitProviderWorkWallet, providerWalletCreditStatements, providerWorkWalletBalance } from "../wallet/provider-work-wallet.js";
import { newId } from "../lib/ids.js";
import { hasScheduledMoveConflict, snapshotMoveAgreement, vehicleFitsMoveBooking } from "./move.js";
import { acceptsTier, standardCategoryOnly, type CarServiceTier } from "./tiers.js";

type Row = Record<string, unknown>;

/** True when this order is the commercial side of a Peebee Car booking. */
export async function isCarOrder(orderId: string): Promise<boolean> {
  if (!(await hasTable("car_bookings"))) return false;
  const res = await db.execute({ sql: "SELECT 1 FROM car_bookings WHERE order_id = ?", args: [orderId] });
  return res.rows.length > 0;
}

/** True when this order is an Ambulance booking (which always requires independent crew acceptance). */
export async function isAmbulanceOrder(orderId: string): Promise<boolean> {
  if (!(await hasTable("car_bookings")) || !(await hasColumn("vehicle_categories", "service_group"))) return false;
  const res = await db.execute({
    sql: `SELECT 1 FROM car_bookings b JOIN vehicle_categories c ON c.id = b.category_id
          WHERE b.order_id = ? AND c.service_group = 'ambulance' LIMIT 1`,
    args: [orderId],
  });
  return res.rows.length > 0;
}

/** What an owner and driver agreed for a vehicle: a share of each ride, or a fixed rent. */
export type DealTerms = {
  feeType: "share" | "rent";
  /** Owner's part of what is left after Peebee's cut (%), for a share deal. */
  ownerSharePercent: number | null;
  rentAmount: number | null;
  rentPeriod: "day" | "week" | null;
};

const PERIOD_MS = { day: 86_400_000, week: 7 * 86_400_000 };

/** Rent owed so far: one charge per started period since the deal began, less what's been paid. */
export function rentDue(deal: DealTerms, startedAt: Date, paidTotal: number, now = new Date()): number {
  if (deal.feeType !== "rent" || !deal.rentAmount || !deal.rentPeriod) return 0;
  const periods = Math.max(1, Math.ceil((now.getTime() - startedAt.getTime()) / PERIOD_MS[deal.rentPeriod]));
  return Math.max(0, periods * deal.rentAmount - paidTotal);
}

/**
 * Splits a settled ride's pool. With no agreement it is the admin/category
 * split. With one, Peebee's cut comes off first (same percentage as always),
 * then what's left goes by the deal: a share goes to the owner by the agreed
 * percentage; with rent the driver keeps it all and the owner is paid the rent
 * owed out of it. The parts always add up exactly.
 */
export function splitWithDeal(
  pool: number,
  shares: CarShares,
  deal: DealTerms | null,
  owedRent: number,
): { owner: number; driver: number; platform: number; rentCollected: number } {
  if (!deal) return { ...splitPool(pool, shares), rentCollected: 0 };
  const platform = Math.floor((pool * shares.platform) / 100);
  const left = pool - platform;
  if (deal.feeType === "share") {
    const owner = Math.floor((left * (deal.ownerSharePercent ?? 0)) / 100);
    return { owner, driver: left - owner, platform, rentCollected: 0 };
  }
  const collected = Math.min(left, Math.max(0, owedRent));
  return { owner: collected, driver: left - collected, platform, rentCollected: collected };
}

/** The agreed terms on an assignment row (null when it carries none, e.g. admin-assigned). */
export function dealOf(assignment: Row | undefined | null): DealTerms | null {
  if (!assignment || !assignment.fee_type) return null;
  return {
    feeType: assignment.fee_type === "rent" ? "rent" : "share",
    ownerSharePercent: assignment.owner_share_percent != null ? Number(assignment.owner_share_percent) : null,
    rentAmount: assignment.rent_amount != null ? Number(assignment.rent_amount) : null,
    rentPeriod: assignment.rent_period === "week" ? "week" : assignment.rent_period === "day" ? "day" : null,
  };
}

/** A category's own split if it sets a complete one that totals 100, otherwise the admin default. */
export function resolveShares(category: Row | null | undefined, defaults: CarShares): CarShares {
  const o = category?.owner_share_percent;
  const d = category?.driver_share_percent;
  const p = category?.platform_share_percent;
  if (o != null && d != null && p != null) {
    const own = { owner: Number(o), driver: Number(d), platform: Number(p) };
    if (Object.values(own).every((n) => Number.isInteger(n) && n >= 0) && own.owner + own.driver + own.platform === 100) return own;
  }
  return defaults;
}

/** Splits a settled ride's pool. Owner and driver are rounded down; the platform keeps the remainder so the parts always add up exactly. */
export function splitPool(pool: number, shares: CarShares): { owner: number; driver: number; platform: number } {
  const owner = Math.floor((pool * shares.owner) / 100);
  const driver = Math.floor((pool * shares.driver) / 100);
  return { owner, driver, platform: pool - owner - driver };
}

/** The app's own price: distance × the category's rate, never below its minimum. */
export function quoteFare(category: Row, distanceKm: number | null): number {
  const rate = Number(category.rate_per_km) || 0;
  const minimum = Number(category.minimum_fare) || 0;
  return roundFare(distanceKm != null ? distanceKm * rate : 0, minimum);
}

/** Most hours a Luxury car can be hired for on one booking. */
export const MAX_HIRE_HOURS = 24;

export type MoveFareOptions = {
  helpersRequested?: number | null;
  pickupFloors?: number | null;
  dropoffFloors?: number | null;
};

export type MoveFareBreakdown = {
  straightLineKm: number;
  estimatedRoadKm: number;
  roadDistanceFactor: number;
  transportFare: number;
  helpersSupported: boolean;
  maxHelpers: number;
  helpersRequested: number;
  helpersIncluded: number;
  helperFeePerHelper: number;
  helperFare: number;
  stairsFeePerFloor: number;
  accessFare: number;
  totalFare: number;
};

/**
 * Canonical Peebee Move freight fare calculation (MOVE-DA05):
 * Estimates road distance using the category's road_distance_factor, computes transport fare,
 * and adds explicit contracted loading helper labor and stairs/access charges so differing
 * labor/access requests are transparently priced and reconciled.
 */
export function moveFareBreakdown(category: Row, straightLineKm: number | null, options: MoveFareOptions = {}): MoveFareBreakdown {
  const safeStraightKm = Math.max(0, Math.round((straightLineKm ?? 0) * 10) / 10);
  const roadDistanceFactor = Number(category.road_distance_factor ?? 1.25);
  const estimatedRoadKm = Math.round(safeStraightKm * roadDistanceFactor * 10) / 10;
  const transportFare = quoteFare(category, estimatedRoadKm);
  const helpersRequested = Math.max(0, Math.floor(Number(options.helpersRequested ?? 0)));
  const helpersSupported = Number(category.helpers_supported ?? 0) === 1 && Number(category.max_helpers ?? 0) > 0;
  const maxHelpers = helpersSupported ? Math.max(0, Math.floor(Number(category.max_helpers ?? 0))) : 0;
  const helpersIncluded = helpersSupported ? Math.min(helpersRequested, maxHelpers) : 0;
  const helperFeePerHelper = Math.max(0, Number(category.helper_fee_per_helper ?? 0));
  const helperFare = helpersIncluded * helperFeePerHelper;
  const stairsFeePerFloor = Math.max(0, Number(category.stairs_fee_per_floor ?? 0));
  const floors = Math.max(0, Math.floor(Number(options.pickupFloors ?? 0))) + Math.max(0, Math.floor(Number(options.dropoffFloors ?? 0)));
  const accessFare = floors * stairsFeePerFloor;
  return {
    straightLineKm: safeStraightKm,
    estimatedRoadKm,
    roadDistanceFactor,
    transportFare,
    helpersSupported,
    maxHelpers,
    helpersRequested,
    helpersIncluded,
    helperFeePerHelper,
    helperFare,
    stairsFeePerFloor,
    accessFare,
    totalFare: transportFare + helperFare + accessFare,
  };
}

/**
 * A category fare: distance × the category's rate (never below its minimum), plus, for Luxury, the hours of hire at the
 * category's hourly rate, and for Cargo/Move when labor/access options are supplied, the contracted helper and stairs fees.
 */
export function categoryFare(category: Row, distanceKm: number | null, hireHours?: number | null, cargoOptions?: MoveFareOptions | null): number {
  if (category.kind === "cargo" && cargoOptions) {
    return moveFareBreakdown(category, distanceKm, cargoOptions).totalFare;
  }
  const hours = category.service_group === "luxury" && hireHours && hireHours > 0 ? Math.min(MAX_HIRE_HOURS, Math.floor(hireHours)) : 0;
  return quoteFare(category, distanceKm) + hours * (Number(category.rate_per_hour) || 0);
}

/** How many online, free drivers with an approved vehicle of this category are within `radiusKm` of a point. */
export async function nearbyCategoryDrivers(categoryId: string, lat: number, lng: number, radiusKm: number): Promise<number> {
  const environment = await getPlatformEnvironment();
  const freshnessClause = environment === "sandbox" ? "" : "AND s.updated_at >= datetime('now', '-30 minutes')";
  const maintClause = (await hasColumn("vehicles", "maintenance_until")) ? "AND (v.maintenance_until IS NULL OR datetime(v.maintenance_until) <= datetime('now'))" : "";
  const result = await db.execute({
    sql: `SELECT s.lat, s.lng FROM car_driver_state s
          JOIN car_partners p ON p.user_id = s.driver_id AND p.driver_status = 'approved'
            AND (p.licence_expiry IS NULL OR date(p.licence_expiry) >= date('now'))
          JOIN vehicles v ON v.id = s.vehicle_id AND v.status = 'approved' AND v.category_id = ? ${maintClause}
          JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.driver_id = s.driver_id AND a.status = 'active'
          WHERE s.online = 1 AND s.lat IS NOT NULL AND s.lng IS NOT NULL ${freshnessClause} AND ${visibleInWorld(environment, "s.driver_id")}
            AND s.driver_id NOT IN (SELECT rider_id FROM orders WHERE rider_id IS NOT NULL AND environment = ? AND stage NOT IN ('Settle', 'Cancelled'))`,
    args: [categoryId, environment],
  });
  return result.rows.filter((r) => haversineKm(lat, lng, Number((r as Row).lat), Number((r as Row).lng)) <= radiusKm).length;
}

/**
 * The nearest eligible driver for an auto-assigned car ride: approved driver,
 * online with an approved vehicle of the booked category, actively assigned
 * to it, not already on a job, not one who declined, and within the admin's
 * pickup radius when both locations are known.
 */
export async function findCarCandidate(
  orderId: string,
  order: Row,
): Promise<{ riderId: string; riderName: string; outOfRange: boolean } | null> {
  const tierColumn = await hasColumn("car_bookings", "service_tier");
  const sizeColumn = await hasColumn("car_bookings", "vehicle_size");
  const booking = (await db.execute({ sql: `SELECT category_id${tierColumn ? ", service_tier" : ""}${sizeColumn ? ", vehicle_size" : ""} FROM car_bookings WHERE order_id = ?`, args: [orderId] })).rows[0] as Row | undefined;
  if (!booking) return null;
  const carSettings = await getCarSettings();
  const { maxPickupKm } = carSettings;
  // A scheduled ride stays unassigned until it opens to drivers.
  if (await hasColumn("car_bookings", "scheduled_for")) {
    const sched = (await db.execute({ sql: "SELECT scheduled_for FROM car_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row | undefined;
    if (sched?.scheduled_for && new Date(`${String(sched.scheduled_for).replace(" ", "T")}Z`).getTime() > Date.now() + carSettings.scheduled.openMinutes * 60000) return null;
  }
  const tier = booking.service_tier as CarServiceTier | undefined;
  const size = booking.vehicle_size === "large" ? "large" : "normal";
  const preference = tier && await hasColumn("vehicles", "accepts_convenient");
  const standardOnly = await standardCategoryOnly("cat");
  const orderEnv = String(order.environment) === "sandbox" ? "sandbox" : "live";
  const moveBooking = (await hasTable("move_bookings"))
    ? ((await db.execute({ sql: "SELECT * FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row | undefined)
    : undefined;
  if (moveBooking && Number(moveBooking.restricted_review_required) === 1 && moveBooking.restricted_review_status !== "approved") {
    return null;
  }
  const hasFreightCols = await hasColumn("vehicles", "verified_payload_kg");
  const hasInsuranceCol = await hasColumn("vehicles", "insurance_expiry");
  const maintClause = hasFreightCols ? "AND (v.maintenance_until IS NULL OR datetime(v.maintenance_until) <= datetime('now'))" : "";
  const freshnessClause = orderEnv === "sandbox" ? "" : "AND s.updated_at >= datetime('now', '-30 minutes')";
  const eligible = await db.execute({
    sql: `SELECT u.id, u.name, s.lat, s.lng${tier ? ", v.service_class, v.seat_capacity" : ""}${preference ? ", v.accepts_convenient" : ""}${hasFreightCols ? ", v.verified_payload_kg, v.cargo_length_cm, v.cargo_width_cm, v.cargo_height_cm, v.available_helpers, v.maintenance_until" : ""}${hasInsuranceCol ? ", v.insurance_expiry" : ""} FROM car_driver_state s
          JOIN users u ON u.id = s.driver_id
          JOIN car_partners p ON p.user_id = s.driver_id AND p.driver_status = 'approved'
            AND (p.licence_expiry IS NULL OR date(p.licence_expiry) >= date('now'))
          JOIN vehicles v ON v.id = s.vehicle_id AND v.status = 'approved' ${tier ? "" : "AND v.category_id = ?"} ${maintClause}
          ${tier ? `JOIN vehicle_categories cat ON cat.id = v.category_id AND cat.kind = 'passenger'${standardOnly}` : ""}
          JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.driver_id = s.driver_id AND a.status = 'active'
          WHERE s.online = 1 ${freshnessClause} AND ${visibleInWorld(orderEnv, "s.driver_id")}
          AND u.id NOT IN (SELECT rider_id FROM orders WHERE rider_id IS NOT NULL AND stage NOT IN ('Settle', 'Cancelled') AND environment = ?)
          AND u.id NOT IN (SELECT rider_id FROM order_rider_exclusions WHERE order_id = ?)`,
    args: [...(tier ? [] : [String(booking.category_id)]), String(order.environment), orderId],
  });
  const lat = order.pickup_lat as number | null;
  const lng = order.pickup_lng as number | null;
  let best: { row: Row; km: number | null; priority: number } | null = null;
  for (const row of eligible.rows as Row[]) {
    if (tier && !acceptsTier(row as { service_class: unknown; accepts_convenient: unknown; seat_capacity: unknown; lat: unknown; lng: unknown }, tier, carSettings.servicePricing!.xlMinSeats, tier === "xl" ? "large" : size)) continue;
    if (tier && (row.lat == null || row.lng == null)) continue;
    if (moveBooking && hasFreightCols && !vehicleFitsMoveBooking(row, moveBooking)) continue;
    if (moveBooking?.scheduled_for && (await hasScheduledMoveConflict(String(row.id), orderEnv, String(moveBooking.scheduled_for), Number(moveBooking.estimated_duration_minutes ?? 90), orderId))) continue;
    const km = lat != null && lng != null && row.lat != null && row.lng != null ? haversineKm(lat, lng, Number(row.lat), Number(row.lng)) : null;
    if (km != null && km > maxPickupKm) continue;
    // Keep Comfort cars for Comfort requests when a Convenient car can serve this ride.
    const priority = tier === "convenient" && row.service_class === "comfort" ? 1 : 0;
    if (!best || priority < best.priority || (priority === best.priority && km != null && (best.km == null || km < best.km))) best = { row, km, priority };
  }
  return best ? { riderId: String(best.row.id), riderName: String(best.row.name), outOfRange: false } : null;
}

/**
 * Pays out a settled car ride. `pool` is what the platform would have paid a
 * boda rider (the escrow released minus fees). It goes to the owner's and
 * driver's wallet balances by the percentages stamped on the booking now;
 * the platform's part stays with Peebee. Runs once — a booking already settled
 * is left alone.
 */
export async function settleCarBooking(order: Row, pool: number, actorId: string, leadingStatements: DbStatement[] = []): Promise<boolean> {
  const orderId = String(order.id);
  const booking = (await db.execute({ sql: "SELECT * FROM car_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (!booking || booking.settled_at) return false;

  const category = (await db.execute({ sql: "SELECT * FROM vehicle_categories WHERE id = ?", args: [String(booking.category_id)] })).rows[0] as Row | undefined;
  const moveRow = (await hasTable("move_bookings"))
    ? ((await db.execute({ sql: "SELECT agreement_snapshot_json, helper_fare FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0] as Row | undefined)
    : undefined;
  const snapshot = moveRow?.agreement_snapshot_json
    ? (JSON.parse(String(moveRow.agreement_snapshot_json)) as { shares?: CarShares; deal?: DealTerms | null; assignmentId?: string | null; vehicleId?: string | null; ownerId?: string | null })
    : null;
  let shares = snapshot?.shares ?? resolveShares(category, (await getCarSettings()).shares);
  // RS2-04 / RS2R-04: For RideShare seat bookings, verify real collected payment exists and honor the immutable accepted shares snapshot (fail closed if corrupted).
  if (!snapshot?.shares && (await hasTable("carpool_seats"))) {
    const hasTermsSnap = await hasColumn("carpool_seats", "terms_snapshot_json");
    const snapRow = (await db.execute({
      sql: `SELECT id${hasTermsSnap ? ", terms_snapshot_json" : ""} FROM carpool_seats WHERE order_id = ? LIMIT 1`,
      args: [orderId],
    })).rows[0] as Row | undefined;
    if (snapRow) {
      const paid = (await db.execute({
        sql: "SELECT 1 FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful' LIMIT 1",
        args: [orderId],
      })).rows.length > 0;
      if (!paid) return false;
      if (hasTermsSnap && snapRow.terms_snapshot_json) {
        let validSnapShares: { owner: number; driver: number; platform: number } | null = null;
        try {
          const snap = JSON.parse(String(snapRow.terms_snapshot_json)) as { shares?: { owner?: number; driver?: number; platform?: number } };
          const s = snap?.shares;
          if (s && Number.isFinite(s.owner) && Number.isFinite(s.driver) && Number.isFinite(s.platform) && Number(s.owner) + Number(s.driver) + Number(s.platform) === 100) {
            validSnapShares = { owner: Number(s.owner), driver: Number(s.driver), platform: Number(s.platform) };
          }
        } catch {
          validSnapShares = null;
        }
        if (!validSnapShares) return false;
        shares = validSnapShares;
      }
    }
  }
  const driverId = String(order.rider_id);
  const reservation = (await hasTable("vip_reservations")) ? (await db.execute({
    sql: "SELECT * FROM vip_reservations WHERE order_id = ? AND environment = ? AND driver_id = ?",
    args: [orderId, String(order.environment), driverId],
  })).rows[0] : undefined;
  const agreement = reservation ? JSON.parse(String(reservation.agreement_json)) as {
    shares: CarShares; deal: DealTerms | null; assignedAt: string;
  } : null;
  if (agreement) shares = agreement.shares;
  const environment = order.environment === "sandbox" ? "sandbox" : "live";
  const withTerms = await hasColumn("vehicle_assignments", "fee_type");
  const hasAsgEnv = await hasColumn("vehicle_assignments", "environment");
  const hasSandboxRentCol = await hasColumn("vehicle_assignments", "rent_paid_total_sandbox");
  const rentCol = environment === "sandbox" && hasSandboxRentCol ? "rent_paid_total_sandbox" : "rent_paid_total";
  const asgEnvSql = hasAsgEnv
    ? environment === "sandbox"
      ? " AND (a.environment = 'sandbox' OR a.id LIKE 'prac_%' OR EXISTS (SELECT 1 FROM users u WHERE u.id = a.driver_id AND (u.is_demo = 1 OR u.id LIKE 'prac_%' OR u.id LIKE 'demo_%')))"
      : " AND a.environment = 'live'"
    : "";
  const assignment = reservation ? (await db.execute({
    sql: `SELECT id AS assignment_id, ${rentCol} AS effective_rent_paid_total FROM vehicle_assignments WHERE id = ?`,
    args: [String(reservation.assignment_id)],
  })).rows[0] : (
    await db.execute({
      sql: `SELECT v.id, v.owner_id, a.id AS assignment_id, a.assigned_at${withTerms ? `, a.fee_type, a.owner_share_percent, a.rent_amount, a.rent_period, a.${rentCol} AS effective_rent_paid_total` : ""}
            FROM vehicle_assignments a JOIN vehicles v ON v.id = a.vehicle_id
            WHERE a.driver_id = ? AND a.status = 'active'${asgEnvSql} ORDER BY (v.id = ?) DESC LIMIT 1`,
      args: [driverId, String(booking.vehicle_id ?? "")],
    })
  ).rows[0] as Row | undefined;
  const deal = agreement ? agreement.deal : snapshot ? (snapshot.deal ?? null) : (withTerms ? dealOf(assignment) : null);
  const rentPaid = Number(assignment?.effective_rent_paid_total ?? 0);
  const owed = deal && assignment ? rentDue(deal, new Date(`${String(agreement?.assignedAt ?? assignment.assigned_at).replace(" ", "T")}Z`), rentPaid) : 0;
  // MOVE-DA05: Contracted loading labor (helper_fare) is reconciled directly to the crew/driver executing loading,
  // while transport/access pool is split per the frozen owner/driver/platform agreement.
  const helperPayout = moveRow ? Math.min(pool, Math.max(0, Number(moveRow.helper_fare ?? 0))) : 0;
  const splitBasePool = pool - helperPayout;
  const parts = splitWithDeal(splitBasePool, shares, deal, owed);
  const vehicleId = reservation ? String(reservation.vehicle_id) : (booking.vehicle_id as string | null) ?? snapshot?.vehicleId ?? (assignment ? String(assignment.id) : null);
  const ownerId = reservation ? String(reservation.owner_id) : (booking.owner_id as string | null) ?? snapshot?.ownerId ?? (assignment ? String(assignment.owner_id) : null);
  // No owner on record (shouldn't happen): the owner's part goes to the driver rather than being lost.
  const ownerAmount = ownerId ? parts.owner : 0;
  const driverAmount = parts.driver + helperPayout + (ownerId ? 0 : parts.owner);
  const effectiveShares = deal?.feeType === "share" ? { owner: 0, driver: 0, platform: shares.platform } : shares;

  const driverCreditStmts = driverAmount > 0
    ? await providerWalletCreditStatements({
        providerType: "car", providerId: driverId, amount: driverAmount, environment,
        referenceType: "car_order", referenceId: orderId, idempotencyKey: `car-settlement:${orderId}:driver`,
        actorId, note: "Peebee Car ride — driver share",
      })
    : [];
  const ownerCreditStmts = ownerId && ownerAmount > 0
    ? await providerWalletCreditStatements({
        providerType: "car", providerId: ownerId, amount: ownerAmount, environment,
        referenceType: "car_order", referenceId: orderId, idempotencyKey: `car-settlement:${orderId}:owner`,
        actorId, note: "Peebee Car ride — owner share",
      })
    : [];

  const claimBookingStmt: DbStatement = {
    sql: `UPDATE car_bookings SET status = 'completed', settled_at = datetime('now'), updated_at = datetime('now'),
            vehicle_id = ?, owner_id = ?, driver_id = ?, share_owner_percent = ?, share_driver_percent = ?, share_platform_percent = ?,
            pool_amount = ?, owner_amount = ?, driver_amount = ?, platform_amount = ?
          WHERE order_id = ? AND settled_at IS NULL`,
    args: [vehicleId, ownerId, driverId, effectiveShares.owner, effectiveShares.driver, effectiveShares.platform, pool, ownerAmount, driverAmount, parts.platform, orderId],
  };
  const rentStmt: DbStatement[] = parts.rentCollected > 0 && assignment
    ? [{ sql: `UPDATE vehicle_assignments SET ${rentCol} = COALESCE(${rentCol}, 0) + ? WHERE id = ?${reservation ? ` AND COALESCE(${rentCol}, 0) = ?` : ""}`,
        args: [parts.rentCollected, String(assignment.assignment_id), ...(reservation ? [rentPaid] : [])] }, ...(reservation ? [requireChangedRow] : [])]
    : [];
  const eventStmt: DbStatement = {
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Settle', ?, ?)",
    args: [
      newId("evt"),
      orderId,
      `Car ride split — owner ${ownerAmount.toLocaleString("en-UG")}, driver ${driverAmount.toLocaleString("en-UG")}, platform ${parts.platform.toLocaleString("en-UG")} (UGX)${helperPayout > 0 ? ` [includes helper labor ${helperPayout.toLocaleString("en-UG")} UGX]` : ""}`,
      actorId,
    ],
  };

  const moveCompleteStmt: DbStatement[] = moveRow
    ? [{
        sql: "UPDATE move_bookings SET freight_stage = 'completed', custody_active = 0, helper_payout_amount = ?, completed_at = datetime('now'), updated_at = datetime('now') WHERE order_id = ?",
        args: [helperPayout, orderId],
      }]
    : [];

  if (driverCreditStmts !== null && ownerCreditStmts !== null) {
    await executeBatch([
      ...leadingStatements,
      claimBookingStmt,
      requireChangedRow,
      ...moveCompleteStmt,
      ...rentStmt,
      ...driverCreditStmts,
      ...ownerCreditStmts,
      eventStmt,
    ]);
    return true;
  }

  if (reservation) throw new Error("VIP settlement requires the provider wallet migration");
  // Fallback when provider_wallets migration has not landed yet.
  await executeBatch([
    ...leadingStatements,
    claimBookingStmt,
    requireChangedRow,
    ...moveCompleteStmt,
    ...rentStmt,
    eventStmt,
  ]);
  if (driverAmount > 0) await creditProviderWorkWallet({
    providerType: "car", providerId: driverId, amount: driverAmount, environment,
    referenceType: "car_order", referenceId: orderId, idempotencyKey: `car-settlement:${orderId}:driver`,
    actorId, note: "Peebee Car ride — driver share", legacyUserId: driverId,
  });
  if (ownerId && ownerAmount > 0) await creditProviderWorkWallet({
    providerType: "car", providerId: ownerId, amount: ownerAmount, environment,
    referenceType: "car_order", referenceId: orderId, idempotencyKey: `car-settlement:${orderId}:owner`,
    actorId, note: "Peebee Car ride — owner share", legacyUserId: ownerId,
  });
  return true;
}

/** Records which vehicle and owner a car ride was given to, the moment a driver is assigned — so the owner sees it live. */
export async function stampCarBooking(orderId: string, driverId: string): Promise<void> {
  await db.execute({
    sql: `UPDATE car_bookings SET
            vehicle_id = (SELECT s.vehicle_id FROM car_driver_state s WHERE s.driver_id = ?),
            owner_id = (SELECT v.owner_id FROM car_driver_state s JOIN vehicles v ON v.id = s.vehicle_id WHERE s.driver_id = ?),
            driver_id = ?, updated_at = datetime('now')
          WHERE order_id = ?`,
    args: [driverId, driverId, driverId, orderId],
  });
  await snapshotMoveAgreement(orderId, driverId).catch(() => undefined);
}

/**
 * Ends an assignment (by the driver, the owner, or Peebee). Rent still owed is taken
 * from the driver's wallet as far as it covers it and paid to the owner; any
 * shortfall is recorded on the assignment so the owner and Peebee can see it.
 */
export async function endAssignment(vehicleId: string, driverId: string, actorId: string): Promise<boolean> {
  const withTerms = await hasColumn("vehicle_assignments", "fee_type");
  const hasSandboxRentCol = await hasColumn("vehicle_assignments", "rent_paid_total_sandbox");
  const a = (await db.execute({
    sql: `SELECT a.*, v.owner_id FROM vehicle_assignments a JOIN vehicles v ON v.id = a.vehicle_id WHERE a.vehicle_id = ? AND a.driver_id = ? AND a.status = 'active'`,
    args: [vehicleId, driverId],
  })).rows[0] as Row | undefined;
  if (!a) return false;
  const ended = await db.execute({ sql: "UPDATE vehicle_assignments SET status = 'ended', ended_at = datetime('now') WHERE id = ? AND status = 'active'", args: [String(a.id)] });
  if (ended.rowsAffected === 0) return false;
  await db.execute({ sql: "UPDATE car_driver_state SET online = 0, vehicle_id = NULL, updated_at = datetime('now') WHERE driver_id = ? AND vehicle_id = ?", args: [driverId, vehicleId] });
  const deal = withTerms ? dealOf(a) : null;
  if (deal && deal.feeType === "rent" && a.owner_id !== driverId) {
    const environment = a.environment === "sandbox" ? "sandbox" : a.environment === "live" ? "live" : ((await getPlatformEnvironment()) === "sandbox" ? "sandbox" : "live");
    const rentCol = environment === "sandbox" && hasSandboxRentCol ? "rent_paid_total_sandbox" : "rent_paid_total";
    const prevPaid = Number(a[rentCol] ?? 0);
    const owed = rentDue(deal, new Date(`${String(a.assigned_at).replace(" ", "T")}Z`), prevPaid);
    if (owed > 0) {
      const column = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
      const workBalance = await providerWorkWalletBalance("car", driverId, environment);
      const balance = workBalance ?? Number(((await db.execute({ sql: `SELECT ${column} AS b FROM users WHERE id = ?`, args: [driverId] })).rows[0] as Row)?.b ?? 0);
      const pay = Math.min(owed, Math.max(0, balance));
      const keyBase = `car-assignment-rent:${a.id}:${environment}:end:paid-${prevPaid}`;
      if (pay > 0 && (await debitProviderWorkWallet({
        providerType: "car", providerId: driverId, amount: pay, environment, kind: "transfer_out",
        referenceType: "car_assignment_rent", referenceId: String(a.id), idempotencyKey: `${keyBase}:driver`,
        legacyUserId: driverId, actorId, note: "Car rent owed at the end of the agreement",
      })) !== null) {
        await creditProviderWorkWallet({
          providerType: "car", providerId: String(a.owner_id), amount: pay, environment,
          referenceType: "car_assignment_rent", referenceId: String(a.id), idempotencyKey: `${keyBase}:owner`,
          legacyUserId: String(a.owner_id), actorId, note: "Car rent received",
        });
        await db.execute({
          sql: `UPDATE vehicle_assignments SET ${rentCol} = COALESCE(${rentCol}, 0) + ? WHERE id = ? AND COALESCE(${rentCol}, 0) = ?`,
          args: [pay, String(a.id), prevPaid],
        });
      }
      if (owed - pay > 0) await db.execute({ sql: "UPDATE vehicle_assignments SET rent_unpaid_at_end = ? WHERE id = ?", args: [owed - pay, String(a.id)] });
    }
  }
  return true;
}
