import { db } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getCarSettings, getPlatformEnvironment, type CarScheduledSettings } from "../lib/settings.js";
import { notifyUser } from "../lib/webpush.js";

type Row = Record<string, unknown>;

/** SQLite's "YYYY-MM-DD HH:MM:SS" (UTC), the format every timestamp here uses. */
export function toDbTime(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function fromDbTime(ts: string): Date {
  return new Date(`${ts.replace(" ", "T")}Z`);
}

/** Scheduled rides can only be used when the admin set a window and the columns exist. */
export async function scheduledAvailable(s: CarScheduledSettings): Promise<boolean> {
  return s.enabled && s.maxAdvanceHours != null && (await hasTable("car_bookings")) && (await hasColumn("car_bookings", "scheduled_for"));
}

/**
 * SQL that hides a scheduled ride from drivers until it opens (shortly before
 * pickup), for queries over `orders o`. Empty when scheduling isn't set up.
 */
export async function openForDriversSql(openMinutes: number): Promise<string> {
  if (!(await hasTable("car_bookings")) || !(await hasColumn("car_bookings", "scheduled_for"))) return "";
  return `AND NOT EXISTS (SELECT 1 FROM car_bookings sb WHERE sb.order_id = o.id AND sb.scheduled_for IS NOT NULL AND sb.scheduled_for > datetime('now', '+${Math.floor(openMinutes)} minutes'))`;
}

/** Validates a requested pickup time against the admin's window. Returns the DB-format time or an error. */
export function validateScheduledFor(iso: string, s: CarScheduledSettings, now = new Date()): { at: string } | { error: string } {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return { error: "That pickup time isn't valid." };
  const lead = (when.getTime() - now.getTime()) / 60000;
  if (lead < s.minLeadMinutes) return { error: `Please book at least ${s.minLeadMinutes} minutes ahead.` };
  if (s.maxAdvanceHours != null && lead > s.maxAdvanceHours * 60) return { error: `Rides can be booked up to ${s.maxAdvanceHours} hours ahead.` };
  return { at: toDbTime(when) };
}

/** Straight-line judgement: can the driver reach the pickup in time at the average speed? */
export function judgeDriver(input: { distanceKm: number | null; minutesToPickup: number; avgSpeedKmh: number; lastPingAgeMinutes: number | null; noSignalMinutes: number }): {
  verdict: "on_track" | "late_risk" | "no_signal";
  etaMinutes: number | null;
} {
  if (input.distanceKm == null || input.lastPingAgeMinutes == null || input.lastPingAgeMinutes > input.noSignalMinutes) return { verdict: "no_signal", etaMinutes: null };
  const eta = (input.distanceKm / input.avgSpeedKmh) * 60;
  return { verdict: eta > Math.max(0, input.minutesToPickup) + 5 ? "late_risk" : "on_track", etaMinutes: Math.round(eta * 10) / 10 };
}

/** Read-only display projection. Never treats the old alert grace as on-time arrival. */
export function scheduledPickupWatch(input: {
  stage: string; assigned: boolean; scheduledFor: string; now: Date;
  distanceKm: number | null; lastPingAgeMinutes: number | null;
  settings: CarScheduledSettings;
}) {
  const { stage, assigned, settings: s, now } = input;
  const checkedAt = now.toISOString();
  const minutesToPickup = (Date.parse(input.scheduledFor) - now.getTime()) / 60000;
  const missed = minutesToPickup < 0;
  const base = { checkedAt, missed, etaMinutes: null as number | null };
  if (stage === "Arrived") return { ...base, status: "arrival_recorded" as const };
  if (!["Create", "Match", "Shop", "Substitute", "Approve", "Fund", "Deliver"].includes(stage)) return null;
  if (!assigned) return { ...base, status: "unassigned" as const };
  if (!s.enabled || s.maxAdvanceHours == null || minutesToPickup > s.watchMinutes) {
    return { ...base, status: "awaiting_watch" as const };
  }
  const estimate = judgeDriver({
    distanceKm: input.distanceKm, minutesToPickup, avgSpeedKmh: s.avgSpeedKmh,
    lastPingAgeMinutes: input.lastPingAgeMinutes, noSignalMinutes: s.noSignalMinutes,
  });
  if (estimate.etaMinutes == null || !Number.isFinite(estimate.etaMinutes)) {
    return { ...base, status: "no_signal" as const };
  }
  const status = missed ? "overdue" : estimate.verdict === "late_risk" ? "late_risk"
    : estimate.etaMinutes > minutesToPickup ? "within_grace" : "provisional" ;
  return { ...base, status, etaMinutes: estimate.etaMinutes } as const;
}

/** Calculate from the currently assigned driver's recorded location, not an old alert. */
export async function readScheduledPickupWatch(orderId: string, environment: string, scheduledFor: string) {
  const order = (await db.execute({
    sql: `SELECT o.stage, o.rider_id, o.pickup_lat, o.pickup_lng, d.lat, d.lng, d.updated_at AS ping_at
          FROM orders o LEFT JOIN car_driver_state d ON d.driver_id = o.rider_id
          WHERE o.id = ? AND o.environment = ?`, args: [orderId, environment],
  })).rows[0];
  if (!order) return null;
  const now = new Date();
  const settings = (await getCarSettings()).scheduled;
  const distanceKm = order.lat != null && order.lng != null && order.pickup_lat != null && order.pickup_lng != null
    ? haversineKm(Number(order.pickup_lat), Number(order.pickup_lng), Number(order.lat), Number(order.lng)) : null;
  const age = order.ping_at ? (now.getTime() - fromDbTime(String(order.ping_at)).getTime()) / 60000 : null;
  return scheduledPickupWatch({ stage: String(order.stage), assigned: !!order.rider_id, scheduledFor, now,
    distanceKm: distanceKm != null && Number.isFinite(distanceKm) ? distanceKm : null,
    lastPingAgeMinutes: age != null && Number.isFinite(age) && age >= 0 ? age : null, settings });
}

/**
 * Every couple of minutes: for assigned scheduled car rides inside the watch
 * window that haven't started yet, check where the driver is. If they look
 * late (or went silent) tell the customer once, so they can re-match. Opening
 * the job to drivers needs no sweep — it's a filter on when they can see it.
 * Straight-line distance only: there's no routing/ETA provider in the app.
 */
export async function sweepScheduledRides(): Promise<{ checked: number; warned: number; opened: number }> {
  const settings = await getCarSettings();
  if (!(await scheduledAvailable(settings.scheduled))) return { checked: 0, warned: 0, opened: 0 };
  const s = settings.scheduled;
  const hasChecks = await hasTable("scheduled_checks");
  if (await hasTable("vip_reservations")) {
    const environment = await getPlatformEnvironment();
    const reminders = await db.execute({
      sql: `SELECT o.id, o.customer_id, o.rider_id, o.stage, b.scheduled_for, r.accepted_at FROM vip_booking_quotes q
            JOIN orders o ON o.id = q.order_id AND o.environment = q.environment
            JOIN car_bookings b ON b.order_id = o.id
            LEFT JOIN vip_reservations r ON r.order_id = o.id AND r.driver_id = o.rider_id
            WHERE o.environment = ? AND o.stage IN ('Create','Match','Fund','Shop') AND b.scheduled_for BETWEEN datetime('now') AND datetime('now', ?)
              AND NOT EXISTS (SELECT 1 FROM order_events e WHERE e.id = 'vip-reminder:' || o.id || ':' || b.scheduled_for || ':' || COALESCE(o.rider_id, 'pending'))
            ORDER BY b.scheduled_for LIMIT 50`,
      args: [environment, `+${s.watchMinutes} minutes`],
    });
    for (const row of reminders.rows) {
      const id = String(row.id);
      const accepted = Boolean(row.accepted_at);
      const inserted = await db.execute({
        sql: "INSERT OR IGNORE INTO order_events (id, order_id, stage, note) VALUES (?, ?, ?, ?)",
        args: [`vip-reminder:${id}:${row.scheduled_for}:${row.rider_id ?? "pending"}`, id, String(row.stage),
          accepted ? "Scheduled VIP reservation reminder" : "Scheduled VIP pickup is approaching; chauffeur confirmation pending"],
      });
      if (!inserted.rowsAffected) continue;
      await notifyUser(String(row.customer_id), {
        title: accepted ? "Your VIP pickup is approaching" : "Your VIP request awaits a chauffeur",
        body: "Open Peebee to review the current booking and payment status.",
        url: `/orders/${id}`, tag: `vip-reminder-${id}`,
      }).catch(() => {});
      if (accepted && row.rider_id) await notifyUser(String(row.rider_id), {
        title: "Scheduled chauffeur service approaching",
        body: "Check the confirmed service interval and vehicle in your Partner app.",
        url: "/dashboard", tag: `vip-reminder-${id}`,
      }).catch(() => {});
    }
  }
  let warned = 0;
  let opened = 0;

  // Customers hear when their ride opens to drivers (once).
  const toOpen = await db.execute({
    sql: `SELECT b.order_id, b.customer_id FROM car_bookings b JOIN orders o ON o.id = b.order_id
          WHERE b.scheduled_for IS NOT NULL AND b.scheduled_opened_at IS NULL AND b.status = 'requested'
            AND b.scheduled_for <= datetime('now', ?) AND o.stage IN ('Create', 'Match') AND o.rider_id IS NULL`,
    args: [`+${s.openMinutes} minutes`],
  }).catch(() => ({ rows: [] as Row[] }));
  for (const row of toOpen.rows as Row[]) {
    const claimed = await db.execute({ sql: "UPDATE car_bookings SET scheduled_opened_at = datetime('now') WHERE order_id = ? AND scheduled_opened_at IS NULL", args: [String(row.order_id)] });
    if (claimed.rowsAffected > 0) {
      opened += 1;
      notifyUser(String(row.customer_id), {
        title: "Your scheduled ride is open to drivers",
        body: "Drivers can now apply. Pick one when they do.",
        url: `/orders/${row.order_id}`,
        tag: `sched-open-${row.order_id}`,
      }).catch(() => {});
    }
  }

  const due = await db.execute({
    sql: `SELECT b.order_id, b.customer_id, b.driver_id, b.scheduled_for, b.scheduled_notified_at, o.pickup_lat, o.pickup_lng
          FROM car_bookings b JOIN orders o ON o.id = b.order_id
          WHERE b.scheduled_for IS NOT NULL AND b.status = 'requested' AND o.rider_id IS NOT NULL
            AND o.stage IN ('Match', 'Shop', 'Substitute', 'Approve')
            AND b.scheduled_for <= datetime('now', ?)
          LIMIT 200`,
    args: [`+${s.watchMinutes} minutes`],
  });
  let checked = 0;
  for (const row of due.rows as Row[]) {
    checked += 1;
    const state = (await db.execute({ sql: "SELECT lat, lng, updated_at FROM car_driver_state WHERE driver_id = ?", args: [String(row.driver_id)] })).rows[0] as Row | undefined;
    const now = Date.now();
    const minutesToPickup = (fromDbTime(String(row.scheduled_for)).getTime() - now) / 60000;
    const distanceKm =
      state?.lat != null && state?.lng != null && row.pickup_lat != null && row.pickup_lng != null
        ? haversineKm(Number(row.pickup_lat), Number(row.pickup_lng), Number(state.lat), Number(state.lng))
        : null;
    const ageMinutes = state?.updated_at ? (now - fromDbTime(String(state.updated_at)).getTime()) / 60000 : null;
    const { verdict, etaMinutes } = judgeDriver({ distanceKm, minutesToPickup, avgSpeedKmh: s.avgSpeedKmh, lastPingAgeMinutes: ageMinutes, noSignalMinutes: s.noSignalMinutes });

    if (hasChecks) {
      const last = (await db.execute({ sql: "SELECT verdict FROM scheduled_checks WHERE order_id = ? ORDER BY checked_at DESC LIMIT 1", args: [String(row.order_id)] })).rows[0] as Row | undefined;
      if (last?.verdict !== verdict) {
        await db.execute({
          sql: `INSERT INTO scheduled_checks (id, order_id, driver_lat, driver_lng, distance_to_pickup_km, eta_minutes, minutes_to_pickup, verdict) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [newId("sck"), String(row.order_id), (state?.lat as number | null) ?? null, (state?.lng as number | null) ?? null, distanceKm, etaMinutes, Math.round(minutesToPickup * 10) / 10, verdict],
        });
      }
    }
    if (verdict !== "on_track" && !row.scheduled_notified_at) {
      const claimed = await db.execute({ sql: "UPDATE car_bookings SET scheduled_notified_at = datetime('now') WHERE order_id = ? AND scheduled_notified_at IS NULL", args: [String(row.order_id)] });
      if (claimed.rowsAffected > 0) {
        warned += 1;
        notifyUser(String(row.customer_id), {
          title: "Your driver may be late",
          body: verdict === "no_signal" ? "We can't see your driver's location. You can keep them or choose another driver." : "Your driver may not make it in time. You can keep them or choose another driver.",
          url: `/orders/${row.order_id}`,
          tag: `sched-late-${row.order_id}`,
        }).catch(() => {});
      }
    }
  }
  return { checked, warned, opened };
}
