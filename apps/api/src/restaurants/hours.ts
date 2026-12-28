import { db } from "../db/client.js";

type Business = Record<string, unknown>;
/** Uganda wall-clock hours. Manual changes last until the next daily boundary. */
export function scheduledOpen(business: Business, now = new Date()): boolean | null {
  const open = String(business.open_time ?? "");
  const close = String(business.close_time ?? "");
  const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!validTime.test(open) || !validTime.test(close) || open === close || business.status !== "active" || !Number.isFinite(now.getTime())) return null;
  const local = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - 3 * 60 * 60 * 1000;
  const boundary = (hm: string) => {
    const [h, m] = hm.split(":").map(Number);
    const today = day + (h * 60 + m) * 60 * 1000;
    return today <= now.getTime() ? today : today - 24 * 60 * 60 * 1000;
  };
  const opened = boundary(open), closed = boundary(close);
  // Before the column is deployed, retain the legacy timestamp behavior.
  const haveManualTimestamp = Object.hasOwn(business, "manual_availability_at");
  const raw = String((haveManualTimestamp ? business.manual_availability_at : business.updated_at) ?? "");
  const updated = Date.parse(raw.includes("T") ? raw : raw.replace(" ", "T") + "Z");
  if (Number.isFinite(updated) && updated >= Math.max(opened, closed)) return null;
  // A null new-column value means no manual override. A malformed stored
  // timestamp is not evidence that an override has expired.
  if (!Number.isFinite(updated) && (!haveManualTimestamp || business.manual_availability_at != null)) return null;
  return opened > closed;
}

export async function reconcileFoodHours(business: Business, now = new Date()): Promise<Business> {
  const next = scheduledOpen(business, now);
  if (next === null || Number(business.is_open) === Number(next)) return business;
  // An in-flight reconciliation cannot overwrite a newer manual switch or schedule edit.
  const haveManualTimestamp = Object.hasOwn(business, "manual_availability_at");
  const versionColumn = haveManualTimestamp ? "manual_availability_at" : "updated_at";
  const nullableText = (value: unknown) => value == null ? null : String(value);
  await db.execute({
    sql: `UPDATE restaurants SET is_open = ?, updated_at = ? WHERE id = ? AND ${versionColumn} IS ? AND open_time IS ? AND close_time IS ? AND status = 'active'`,
    args: [Number(next), now.toISOString(), String(business.id), nullableText(business[versionColumn]), nullableText(business.open_time), nullableText(business.close_time)],
  });
  const result = await db.execute({sql:"SELECT * FROM restaurants WHERE id = ?", args:[String(business.id)]});
  return result.rows[0] ?? business;
}

export async function sweepFoodHours(): Promise<void> {
  const result = await db.execute("SELECT * FROM restaurants WHERE status = 'active' AND open_time IS NOT NULL AND close_time IS NOT NULL");
  for (const row of result.rows) await reconcileFoodHours(row);
}
