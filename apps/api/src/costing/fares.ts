/**
 * Fares for the API: the shared engine (packages/shared/src/pricing.ts) fed with the admin's settings and the live
 * conditions around the order (time of day, demand). Quotes, bookings and receipts all come through here.
 */
import { ceil500, computeFare, floor500, type FareBreakdown, type FareInput, type FareService } from "@peebee/shared";
import { routeDistanceKm, stopFeeTotal, type Point } from "../orders/ride-extras.js";
import { db } from "../db/client.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { getPricingConfig } from "./config.js";

type Row = Record<string, unknown>;

const DEMAND_CACHE_TTL_MS = 60_000;
const DEMAND_CACHE_MAX_ENTRIES = 200;
/** ~10 km half-width bounding box around pickup for local supply/demand scoping. */
const DEMAND_AREA_DEG = 0.09;
const demandCache = new Map<string, { at: number; value: number | null }>();

export function clearDemandCache(): void {
  demandCache.clear();
}

function demandCacheKey(env: string, service?: FareService, pickup?: Point | null): string {
  const cell = pickup && Number.isFinite(pickup.lat) && Number.isFinite(pickup.lng)
    ? `${Math.round(pickup.lat * 10) / 10},${Math.round(pickup.lng * 10) / 10}`
    : "global";
  return `${env}:${service ?? "any"}:${cell}`;
}

function isCarService(service?: FareService): boolean {
  return service === "car_convenient" || service === "car_comfort" || service === "car_xl";
}

/**
 * Open requests divided by eligible online riders/drivers in the same environment, service and pickup area,
 * or null when local supply cannot be reliably determined. Cached per scope for 60 seconds.
 */
export async function currentDemandRatio(options?: { service?: FareService; pickup?: Point | null; env?: string }): Promise<number | null> {
  try {
    const env = options?.env ?? await getPlatformEnvironment();
    const service = options?.service;
    const pickup = options?.pickup ?? null;
    const key = demandCacheKey(env, service, pickup);
    const cached = demandCache.get(key);
    if (cached && Date.now() - cached.at < DEMAND_CACHE_TTL_MS) return cached.value;

    const orderWhere: string[] = [
      "environment = ?",
      "stage = 'Match'",
      "rider_id IS NULL",
      "created_at > datetime('now', '-30 minutes')",
    ];
    const orderArgs: Array<string | number> = [env];

    const hasCarBookings = await hasTable("car_bookings");
    if (service === "boda") {
      orderWhere.push("is_ride = 1 AND type = 'parcel'");
      if (hasCarBookings) orderWhere.push("NOT EXISTS (SELECT 1 FROM car_bookings cb WHERE cb.order_id = orders.id)");
    } else if (isCarService(service)) {
      orderWhere.push("is_ride = 1 AND type = 'parcel'");
      if (hasCarBookings) orderWhere.push("EXISTS (SELECT 1 FROM car_bookings cb WHERE cb.order_id = orders.id)");
    } else if (service === "parcel") {
      orderWhere.push("is_ride = 0 AND type = 'parcel'");
    }

    const hasPickup = !!(pickup && Number.isFinite(pickup.lat) && Number.isFinite(pickup.lng));
    const minLat = hasPickup ? pickup!.lat - DEMAND_AREA_DEG : 0;
    const maxLat = hasPickup ? pickup!.lat + DEMAND_AREA_DEG : 0;
    const minLng = hasPickup ? pickup!.lng - DEMAND_AREA_DEG : 0;
    const maxLng = hasPickup ? pickup!.lng + DEMAND_AREA_DEG : 0;

    if (hasPickup) {
      const [hasOrderPickupLat, hasOrderPickupLng] = await Promise.all([
        hasColumn("orders", "pickup_lat"),
        hasColumn("orders", "pickup_lng"),
      ]);
      if (hasOrderPickupLat && hasOrderPickupLng) {
        orderWhere.push("pickup_lat BETWEEN ? AND ? AND pickup_lng BETWEEN ? AND ?");
        orderArgs.push(minLat, maxLat, minLng, maxLng);
      }
    }

    let onlineQuery: { sql: string; args: Array<string | number> };
    if (isCarService(service) && (await hasTable("car_driver_state")) && (await hasTable("car_partners"))) {
      const carWhere = ["s.online = 1", "p.driver_status = 'approved'"];
      const carArgs: Array<string | number> = [];
      if (hasPickup) {
        carWhere.push("s.lat BETWEEN ? AND ? AND s.lng BETWEEN ? AND ?");
        carArgs.push(minLat, maxLat, minLng, maxLng);
        carWhere.push("(s.updated_at IS NULL OR s.updated_at > datetime('now', '-15 minutes'))");
      }
      onlineQuery = {
        sql: `SELECT COUNT(*) AS n FROM car_driver_state s JOIN car_partners p ON p.user_id = s.driver_id WHERE ${carWhere.join(" AND ")}`,
        args: carArgs,
      };
    } else {
      const riderWhere = ["is_online = 1", "verified = 1"];
      const riderArgs: Array<string | number> = [];
      if (hasPickup) {
        const [hasStageLat, hasStageLng] = await Promise.all([
          hasColumn("riders", "stage_lat"),
          hasColumn("riders", "stage_lng"),
        ]);
        if (hasStageLat && hasStageLng) {
          riderWhere.push("stage_lat BETWEEN ? AND ? AND stage_lng BETWEEN ? AND ?");
          riderArgs.push(minLat, maxLat, minLng, maxLng);
        }
      }
      onlineQuery = {
        sql: `SELECT COUNT(*) AS n FROM riders WHERE ${riderWhere.join(" AND ")}`,
        args: riderArgs,
      };
    }

    const [open, online] = await Promise.all([
      db.execute({ sql: `SELECT COUNT(*) AS n FROM orders WHERE ${orderWhere.join(" AND ")}`, args: orderArgs }),
      db.execute(onlineQuery),
    ]);
    const supply = Number((online.rows[0] as Row).n);
    const value = supply > 0 ? Number((open.rows[0] as Row).n) / supply : null;
    if (demandCache.size >= DEMAND_CACHE_MAX_ENTRIES) demandCache.clear();
    demandCache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    return null;
  }
}

/** One fare under the admin's pricing settings. The ratio is only looked up when the demand multiplier is switched on. */
export async function engineFare(input: Omit<FareInput, "now"> & { now?: Date }): Promise<FareBreakdown> {
  const cfg = await getPricingConfig();
  const demandRatio = input.demandRatio !== undefined
    ? input.demandRatio
    : cfg.multipliers.demand.enabled
      ? await currentDemandRatio({ service: input.service, pickup: input.pickup })
      : null;
  return computeFare(cfg, { ...input, now: input.now ?? new Date(), demandRatio });
}

export type { FareService };

/** Saves how a fare was built beside the order, so a later settings change can't alter what the customer was shown. */
export async function saveFareBreakdown(orderId: string, breakdown: FareBreakdown | null): Promise<void> {
  if (!breakdown || !(await hasColumn("orders", "fare_breakdown"))) return;
  await db.execute({ sql: "UPDATE orders SET fare_breakdown = ? WHERE id = ?", args: [JSON.stringify(breakdown), orderId] });
}

/** Quotes and bookings price the same full Boda route, add the admin's stop fee, and honor the configured fare ceiling. */
export async function engineBodaFare(
  route: { pickup: Point; destination: Point; stops: Point[] },
  rates: { ratePerKm: number; minimumFare: number },
  stopFee: number,
) {
  const cfg = await getPricingConfig();
  const distanceKm = routeDistanceKm([route.pickup, ...route.stops, route.destination]);
  const fare = await engineFare({ service: "boda", rates, distanceKm, pickup: route.pickup, dropoff: route.destination });
  const stopFees = stopFeeTotal(route.stops.length, stopFee);
  const rawTotal = fare.total + stopFees;
  const maxConfigured = cfg.profiles.boda.maximumFare > 0 ? Math.max(floor500(cfg.profiles.boda.maximumFare), ceil500(1)) : 0;
  const maximumApplied = maxConfigured > 0 && rawTotal > maxConfigured;
  const cappedTotal = maximumApplied ? maxConfigured : rawTotal;
  const capReduction = cappedTotal - rawTotal;
  const lines = [
    ...fare.lines,
    ...(stopFees ? [{ key: "stops", label: "Stop fees", amount: stopFees }] : []),
    ...(maximumApplied && capReduction < 0 ? [{ key: "maximum_cap", label: "Maximum fare ceiling", amount: capReduction }] : []),
  ];
  const breakdown: FareBreakdown = {
    ...fare,
    lines,
    subtotal: fare.subtotal + stopFees,
    maximumApplied: fare.maximumApplied || maximumApplied,
    total: cappedTotal,
    roundedFrom: maximumApplied ? null : fare.roundedFrom == null ? null : fare.roundedFrom + stopFees,
  };
  return { distanceKm, base: fare.total, stopFees, total: breakdown.total, breakdown };
}

/** Preserve the route and stop lines when an offer/counter changes the agreed total. */
export function withAgreedFare(fare: FareBreakdown, amount: number): FareBreakdown {
  const oldAdjustment = fare.lines.filter((line) => line.key === "fare_offer").reduce((sum, line) => sum + line.amount, 0);
  const adjustment = amount - (fare.total - oldAdjustment);
  return { ...fare, lines: [...fare.lines.filter((line) => line.key !== "fare_offer"), { key: "fare_offer", label: "Agreed fare adjustment", amount: adjustment }], subtotal: fare.subtotal - oldAdjustment + adjustment, total: amount, roundedFrom: null };
}

/** Optional SQL fragment keeps amount and its receipt snapshot in the same update. */
export async function agreedFarePatch(raw: unknown, amount: number): Promise<{ sql: string; args: string[] }> {
  if (typeof raw === "string" && await hasColumn("orders", "fare_breakdown")) {
    try {
      const fare = JSON.parse(raw) as FareBreakdown;
      if (Array.isArray(fare.lines) && Number.isFinite(fare.total) && Number.isFinite(fare.subtotal)) return { sql: ", fare_breakdown = ?", args: [JSON.stringify(withAgreedFare(fare, amount))] };
    } catch { /* Older orders without a snapshot retain their existing receipt. */ }
  }
  return { sql: "", args: [] };
}
