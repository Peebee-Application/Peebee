import { db } from "../db/client.js";
import { hasColumn, hasTable } from "../lib/schema.js";

const startEvent = (id: string) => `chauffeur-start:${id}`;
const finishEvent = (id: string) => `chauffeur-finish:${id}`;

export async function retainedHire(orderId: string, environment: string) {
  if (!(await hasColumn("car_bookings", "hire_hours"))) return null;
  const row = (await db.execute({
    sql: `SELECT b.hire_hours, start.created_at AS started_at, finish.created_at AS finished_at
          FROM car_bookings b
          LEFT JOIN order_events start ON start.id = ? AND start.order_id = b.order_id
          LEFT JOIN order_events finish ON finish.id = ? AND finish.order_id = b.order_id
          WHERE b.order_id = ? AND b.environment = ? AND b.hire_hours > 0`,
    args: [startEvent(orderId), finishEvent(orderId), orderId, environment],
  })).rows[0];
  if (!row) return null;
  const hours = Number(row.hire_hours);
  const startedAt = row.started_at ? new Date(String(row.started_at)).toISOString() : null;
  const adjustmentReady = await hasTable("vip_hire_adjustments");
  const adjustments = adjustmentReady ? (await db.execute({
    sql: `SELECT id, kind, status, duration_minutes, amount, proposed_end_at, reason, decided_at
          FROM vip_hire_adjustments WHERE order_id = ? AND environment = ?
          ORDER BY created_at DESC, id DESC`,
    args: [orderId, environment],
  })).rows : [];
  const revisedEnd = adjustments.find((a) => a.status === "applied" && a.kind !== "dispute")?.proposed_end_at;
  const endsAt = startedAt ? revisedEnd ? String(revisedEnd) : new Date(Date.parse(startedAt) + hours * 3_600_000).toISOString() : null;
  const latestBreak = adjustments.find((a) => a.status === "applied" && a.kind === "break");
  const pauseEnd = latestBreak ? Date.parse(String(latestBreak.decided_at)) + Number(latestBreak.duration_minutes) * 60_000 : 0;
  const pausedUntil = pauseEnd > Date.now() ? new Date(pauseEnd).toISOString() : null;
  return {
    hours, startedAt, endsAt,
    paidMinutes: hours * 60 + adjustments.reduce((sum, a) => sum + (a.status === "applied" && a.kind === "extension" ? Number(a.duration_minutes) : 0), 0),
    remainingSeconds: endsAt ? Math.max(0, Math.ceil((Date.parse(endsAt) - Math.max(Date.now(), pauseEnd)) / 1000)) : hours * 3600,
    pausedUntil,
    driverConfirmedAt: row.finished_at ? new Date(String(row.finished_at)).toISOString() : null,
    adjustment: adjustments.find((a) => a.status === "proposed" || a.status === "review") ?? null,
  };
}

/** Keep the order in PickedUp until both parties acknowledge that the paid service was delivered. */
export async function recordChauffeurEvent(order: Record<string, unknown>, actorId: string, action: "start" | "finish") {
  const id = String(order.id);
  const starting = action === "start";
  const adjustmentReady = !starting && await hasTable("vip_hire_adjustments");
  const result = await db.execute({
    sql: `INSERT OR IGNORE INTO order_events (id, order_id, stage, note, actor_id, created_at)
          SELECT ?, o.id, 'PickedUp', ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          FROM orders o JOIN car_bookings b ON b.order_id = o.id AND b.environment = o.environment
          WHERE o.id = ? AND o.environment = ? AND o.stage = 'PickedUp' AND o.rider_id IS ?
            AND b.hire_hours > 0 AND o.${starting ? "customer_id" : "rider_id"} = ?
            AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.type = 'collection' AND p.status = 'successful')
            ${adjustmentReady ? "AND NOT EXISTS (SELECT 1 FROM vip_hire_adjustments a WHERE a.order_id = o.id AND a.status IN ('proposed','review'))" : ""}
            ${starting ? "" : `AND EXISTS (SELECT 1 FROM order_events start
              WHERE start.id = ? AND start.order_id = o.id
                AND julianday('now') >= COALESCE(${adjustmentReady ? `(SELECT julianday(a.proposed_end_at) FROM vip_hire_adjustments a
                    WHERE a.order_id = o.id AND a.status = 'applied' AND a.kind <> 'dispute' ORDER BY a.created_at DESC, a.id DESC LIMIT 1),` : ""}
                  julianday(start.created_at) + b.hire_hours / 24.0))`}`,
    args: [
      starting ? startEvent(id) : finishEvent(id),
      starting ? "Customer verified destination arrival and began retained chauffeur service" : "Assigned chauffeur confirmed retained service delivery",
      actorId, id, String(order.environment), typeof order.rider_id === "string" ? order.rider_id : null, actorId,
      ...(starting ? [] : [startEvent(id)]),
    ],
  });
  return result.rowsAffected > 0;
}
