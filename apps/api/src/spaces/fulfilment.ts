import type { SpacesConfig, Values } from "@peebee/shared";
import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment as env } from "../lib/settings.js";
import { getSpacesConfig } from "./config.js";
import { contact } from "./validation.js";

const kitConfigKeys: Record<string, keyof SpacesConfig> = {
  cutlery: "cutleryProductId",
  bedsheets: "bedsheetsProductId",
  mattress: "mattressProductId",
  gas_burner: "gasBurnerProductId",
};

export function kitProduct(config: SpacesConfig, kit?: string): string | undefined {
  if (!kit) return undefined;
  const key = kitConfigKeys[kit];
  if (!key) return undefined;
  const value = String(config[key] ?? "").trim();
  return value || undefined;
}

export async function pickupFor(
  bookingId: string,
  userId: string,
  environment: string,
): Promise<{ pickup_job: string; pickup_status: string } | undefined> {
  if (!(await hasTable("work_jobs"))) return undefined;
  const row = (
    await db.execute({
      sql: "SELECT id, status FROM work_jobs WHERE customer_id = ? AND idempotency_key = ? AND environment = ? ORDER BY rowid DESC LIMIT 1",
      args: [userId, `spaces-pickup:${bookingId}`, environment],
    })
  ).rows[0];
  if (!row) return undefined;
  return {
    pickup_job: String(row.id),
    pickup_status: String(row.status),
  };
}

export async function preparePickup(
  spacePickup: { booking: string; destination: string; expectedCharge: number },
  userId: string,
  serviceId: string,
  requireApproval: boolean,
): Promise<{
  idempotencyKey: string;
  quantity: number;
  address: string;
  area?: string;
  lat?: number;
  lng?: number;
  details: string;
  boostTier: "none";
  urgentBonusUgx: number;
} | null> {
  if (!requireApproval) return null;
  const config = await getSpacesConfig();
  if (!config.enabled || !config.pickupServiceId || config.pickupServiceId !== serviceId) return null;
  if (contact(spacePickup.destination)) return null;

  const environment = await env();
  if (!(await hasTable("space_bookings")) || !(await hasTable("spaces"))) return null;

  const row = (
    await db.execute({
      sql: `SELECT b.id, b.starts, b.ends, b.detail, b.access_json, s.public_json
            FROM space_bookings b
            JOIN spaces s ON s.id = b.space_id
            WHERE b.id = ? AND b.customer = ? AND s.environment = ? AND s.cluster = 'storage' AND b.status = 'confirmed'`,
      args: [spacePickup.booking, userId, environment],
    })
  ).rows[0];
  if (!row || Date.now() < Number(row.starts)) return null;

  const intakeConfirmed = (
    await db.execute({
      sql: `SELECT payload FROM space_events
            WHERE booking = ? AND kind = 'intake' AND confirmed_by IS NOT NULL
              AND unixepoch(recorded_at)*1000+999 >= ?
              AND NOT EXISTS (SELECT 1 FROM space_events WHERE booking = ? AND kind = 'release')`,
      args: [spacePickup.booking, row.starts, spacePickup.booking],
    })
  ).rows[0];
  if (!intakeConfirmed) return null;

  const access: Values = JSON.parse(String(row.access_json ?? "{}"));
  const pub: Values = JSON.parse(String(row.public_json ?? "{}"));
  const detail: Values = JSON.parse(String(row.detail ?? "{}"));

  const actualCount = Number(JSON.parse(String(intakeConfirmed.payload)).count);
  if (!Number.isSafeInteger(actualCount) || actualCount < 1 || actualCount > Number(detail.quantity)) return null;
  const area = (pub.zone || pub.parish || pub.division || pub.district || "").trim().slice(0, 80) || undefined;
  const addressParts = [access.plot_unit, pub.zone, pub.parish, pub.division, pub.district]
    .map((v) => (v ?? "").trim())
    .filter(Boolean);
  const address = (addressParts.join(", ") || "Verified storage location").slice(0, 200);

  const latNum = Number(access.exact_lat);
  const lngNum = Number(access.exact_lng);
  const lat = Number.isFinite(latNum) && latNum >= -90 && latNum <= 90 ? latNum : undefined;
  const lng = Number.isFinite(lngNum) && lngNum >= -180 && lngNum <= 180 ? lngNum : undefined;

  const detailLines = [
    `Spaces storage pickup (${spacePickup.booking})`,
    detail.title ? `Facility: ${detail.title}` : "",
    detail.category ? `Category: ${detail.category}${actualCount ? ` (qty ${actualCount})` : ""}` : "",
    access.access_notes ? `Access: ${access.access_notes}` : "",
    `Destination: ${spacePickup.destination.trim()}`,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 1000);

  return {
    idempotencyKey: `spaces-pickup:${spacePickup.booking}`,
    quantity: 1,
    address: address.length >= 3 ? address : "Verified storage location",
    area,
    lat,
    lng,
    details: detailLines,
    boostTier: "none",
    urgentBonusUgx: 0,
  };
}
