import { z } from "zod";
import { db } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { visibleInWorld } from "../practice/people.js";
import { hasColumn, hasTable } from "../lib/schema.js";

export const vipExtraKinds = ["child_seat", "flowers", "airport_meet", "water"] as const;
const extra = z.enum(vipExtraKinds);

export const vipRequirementsSchema = z.object({
  passengers: z.number().int().min(1).max(60),
  luggage: z.number().int().min(0).max(60),
  wheelchairAccessible: z.boolean(),
  extras: z.array(z.object({ kind: extra, quantity: z.number().int().min(1).max(60) }))
    .max(vipExtraKinds.length).refine((rows) => new Set(rows.map((r) => r.kind)).size === rows.length),
  instructions: z.string().trim().max(300).optional(),
});
export type VipRequirements = z.infer<typeof vipRequirementsSchema>;
export const singlePassenger: VipRequirements = { passengers: 1, luggage: 0, wheelchairAccessible: false, extras: [] };

export const vipInventorySchema = z.object({
  passengerSeats: z.number().int().min(1).max(60),
  luggagePieces: z.number().int().min(0).max(60),
  wheelchairAccessible: z.boolean(),
  extras: z.array(z.object({ kind: extra, quantity: z.number().int().min(0).max(60), unitPrice: z.number().int().min(0).max(10_000_000) }))
    .max(vipExtraKinds.length).refine((rows) => new Set(rows.map((r) => r.kind)).size === rows.length),
});

export const isVipContract = async (orderId: string, environment: string) => (await hasTable("vip_booking_quotes")) &&
  !!(await db.execute({ sql: "SELECT 1 FROM vip_booking_quotes WHERE order_id = ? AND environment = ?", args: [orderId, environment] })).rows[0];

type World = "live" | "sandbox";
type Window = { startsAt: string; endsAt: string; reserveFrom: string; reserveUntil: string };

export function serviceWindow(start: Date, distanceKm: number, hireHours: number, speed: number, bufferMinutes: number): Window {
  // One minute is the structural minimum to represent a positive interval.
  const tripMs = Math.max(60_000, Math.ceil(distanceKm / speed * 3_600_000));
  const end = start.getTime() + tripMs + hireHours * 3_600_000;
  return {
    startsAt: start.toISOString(), endsAt: new Date(end).toISOString(),
    reserveFrom: new Date(start.getTime() - bufferMinutes * 60_000).toISOString(),
    reserveUntil: new Date(end + bufferMinutes * 60_000).toISOString(),
  };
}

export async function supplyQuery(input: {
  environment: World; categoryId: string; window: Window; requirements: VipRequirements;
  customerId: string; immediate: boolean; freshnessMinutes: number;
  selection?: { vehicleId: string; driverId: string; assignmentId: string }; orderId?: string;
  exclude?: { vehicleId: string; driverId: string };
}) {
  const { environment, window, requirements, selection } = input;
  const [rideshare, rentals, duration] = await Promise.all([
    hasTable("carpool_trips"), hasTable("rentals"), hasColumn("carpool_trips", "estimated_duration_min"),
  ]);
  return {
    sql: `SELECT v.id AS vehicle_id, v.owner_id, a.driver_id, a.id AS assignment_id,
            a.fee_type, a.owner_share_percent, a.rent_amount, a.rent_period, a.assigned_at, a.rent_paid_total,
            i.extras_json, i.passenger_seats, s.lat, s.lng
          FROM vip_vehicle_inventory i
          JOIN vehicles v ON v.id = i.vehicle_id AND v.status = 'approved'
          JOIN car_partners owner ON owner.user_id = v.owner_id AND owner.owner_status = 'approved'
          JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.status = 'active'
          JOIN car_partners d ON d.user_id = a.driver_id AND d.driver_status = 'approved'
          LEFT JOIN car_driver_state s ON s.driver_id = a.driver_id AND s.vehicle_id = v.id
          WHERE i.environment = ? AND v.category_id = ?
            AND i.verified_by IS NOT NULL AND i.verification_expires_at >= ?
            AND i.passenger_seats >= ? AND i.luggage_pieces >= ?
            AND i.wheelchair_accessible >= ? AND a.driver_id <> ? AND v.owner_id <> ?
            AND date(d.licence_expiry) >= date(?) AND d.licence_key IS NOT NULL
            AND ${visibleInWorld(environment, "a.driver_id")} AND ${visibleInWorld(environment, "v.owner_id")}
            ${input.immediate ? "AND s.online = 1 AND s.lat IS NOT NULL AND s.lng IS NOT NULL AND julianday(s.updated_at) >= julianday('now', ?)" : ""}
            ${selection ? "AND v.id = ? AND a.driver_id = ? AND a.id = ?" : ""}
            ${input.exclude ? "AND v.id <> ? AND a.driver_id <> ?" : ""}
            ${input.orderId ? "AND NOT EXISTS (SELECT 1 FROM order_rider_exclusions e WHERE e.order_id = ? AND e.rider_id = a.driver_id)" : ""}
            AND NOT EXISTS (
              SELECT 1 FROM vip_vehicle_blackouts b WHERE b.vehicle_id = v.id AND b.environment = i.environment
                AND b.starts_at < ? AND b.ends_at > ?
            )
            ${rideshare ? `AND NOT EXISTS (
              SELECT 1 FROM carpool_trips t WHERE t.environment = i.environment AND (t.driver_id = a.driver_id OR t.vehicle_id = v.id)
                AND t.status IN ('open','full','departed') AND (t.status = 'departed' OR
                  (julianday(t.depart_at) < julianday(?) AND
                   julianday(t.depart_at) + MAX(90, 30 + ${duration ? "COALESCE(NULLIF(t.estimated_duration_min,0), MAX(45,ROUND(COALESCE(t.distance_km,0)*60/45.0)))" : "MAX(45,ROUND(COALESCE(t.distance_km,0)*60/45.0))"}) / 1440.0 > julianday(?)))
            )` : ""}
            ${rentals ? `AND NOT EXISTS (SELECT 1 FROM rentals r WHERE r.vehicle_id = v.id AND r.environment = i.environment
                 AND r.status IN ('approved','active','disputed') AND julianday(r.starts_at) < julianday(?) AND julianday(r.ends_at) > julianday(?))` : ""}
            AND NOT EXISTS (
              SELECT 1 FROM vip_reservations r JOIN orders occupied ON occupied.id = r.order_id
              WHERE r.environment = i.environment AND (r.driver_id = a.driver_id OR r.vehicle_id = v.id)
                AND occupied.rider_id = r.driver_id AND occupied.stage NOT IN ('Cancelled', 'Settle') AND r.order_id <> ?
                AND (occupied.stage IN ('Deliver', 'Arrived', 'PickedUp', 'Handover') OR (r.reserve_from < ? AND r.reserve_until > ?))
            )
            AND NOT EXISTS (
              SELECT 1 FROM orders occupied LEFT JOIN car_bookings b ON b.order_id = occupied.id
              WHERE occupied.environment = i.environment AND (occupied.rider_id = a.driver_id OR b.vehicle_id = v.id)
                AND occupied.stage NOT IN ('Cancelled', 'Settle') AND occupied.id <> ?
                AND NOT EXISTS (SELECT 1 FROM vip_reservations r WHERE r.order_id = occupied.id)
            )
            AND NOT EXISTS (
              SELECT 1 FROM json_each(?) requested WHERE NOT EXISTS (
                SELECT 1 FROM json_each(i.extras_json) offered
                WHERE json_extract(offered.value, '$.kind') = json_extract(requested.value, '$.kind')
                  AND json_extract(offered.value, '$.quantity') >= json_extract(requested.value, '$.quantity')
              )
            )
          ORDER BY v.id, a.driver_id`,
    args: [environment, input.categoryId, window.reserveUntil, requirements.passengers, requirements.luggage,
      Number(requirements.wheelchairAccessible), input.customerId, input.customerId, window.reserveUntil,
      ...(input.immediate ? [`-${input.freshnessMinutes} minutes`] : []),
      ...(selection ? [selection.vehicleId, selection.driverId, selection.assignmentId] : []),
      ...(input.exclude ? [input.exclude.vehicleId, input.exclude.driverId] : []),
      ...(input.orderId ? [input.orderId] : []),
      window.reserveUntil, window.reserveFrom,
      ...(rideshare ? [window.reserveUntil, window.reserveFrom] : []),
      ...(rentals ? [window.reserveUntil, window.reserveFrom] : []),
      input.orderId ?? "", window.reserveUntil, window.reserveFrom,
      input.orderId ?? "", JSON.stringify(requirements.extras)],
  };
}

export async function findVipSupply(input: Parameters<typeof supplyQuery>[0] & { pickupLat: number; pickupLng: number; maxPickupKm: number; exactExtras?: string }) {
  const candidates = (await db.execute(await supplyQuery(input))).rows;
  const eligible = candidates.flatMap((row) => {
    const distance = row.lat != null && row.lng != null
      ? haversineKm(input.pickupLat, input.pickupLng, Number(row.lat), Number(row.lng))
      : null;
    if (input.immediate && (distance == null || distance > input.maxPickupKm)) return [];
    const offered = JSON.parse(String(row.extras_json)) as z.infer<typeof vipInventorySchema>["extras"];
    const extras = input.requirements.extras.map(({ kind, quantity }) => ({ kind, quantity, unitPrice: offered.find((e) => e.kind === kind)!.unitPrice }));
    if (input.exactExtras && JSON.stringify(extras) !== input.exactExtras) return [];
    const extrasAmount = extras.reduce((total, item) => total + item.quantity * item.unitPrice, 0);
    return [{ row, distance, extras, extrasAmount }];
  });
  return eligible.sort((a, b) => a.extrasAmount - b.extrasAmount ||
    (input.immediate ? (a.distance ?? Infinity) - (b.distance ?? Infinity) : 0))[0] ?? null;
}

export function quoteWindow(row: Record<string, unknown>): Window {
  return { startsAt: String(row.starts_at), endsAt: String(row.ends_at), reserveFrom: String(row.reserve_from), reserveUntil: String(row.reserve_until) };
}

export function quoteSelection(row: Record<string, unknown>) {
  return { vehicleId: String(row.vehicle_id), driverId: String(row.driver_id), assignmentId: String(row.assignment_id) };
}
