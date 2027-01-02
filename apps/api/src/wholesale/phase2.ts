import {
  evaluatePoolProgress,
  haversineKm,
  parseUssdLotDraft,
  type WholesalePool,
  type WholesalePoolStatus,
} from "@peebee/shared";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import type { PlatformEnvironment } from "../lib/settings.js";
import { sendPushToUser } from "../lib/webpush.js";
import { postLedgerTransaction } from "../ledger/service.js";
import { getWholesaleSettings } from "./settings.js";

type Row = Record<string, unknown>;

/**
 * Phase 2: Send Harvest Rescue push alerts to nearby `/food` venues.
 * Deduplicates per `(lot_id, recipient_user_id)` via `wholesale_rescue_notifications`.
 */
export async function dispatchHarvestRescueAlerts(lotId: string): Promise<{
  sent: number;
  skipped: number;
  reason?: string;
}> {
  const settings = await getWholesaleSettings();
  if (!settings.rescuePushEnabled) return { sent: 0, skipped: 0, reason: "rescue_push_disabled" };
  if (!(await hasTable("wholesale_lots")) || !(await hasTable("wholesale_rescue_notifications"))) {
    return { sent: 0, skipped: 0, reason: "migration_pending" };
  }

  const lotRes = await db.execute({
    sql: "SELECT id, title, district, lat, lng, freshness_tier, base_price_ugx, rescue_discount_pct FROM wholesale_lots WHERE id = ? AND active = 1 LIMIT 1",
    args: [lotId],
  });
  const lot = lotRes.rows[0] as Row | undefined;
  if (!lot) return { sent: 0, skipped: 0, reason: "lot_not_found" };
  const tier = String(lot.freshness_tier ?? "standard");
  if (tier !== "harvest_rescue" && tier !== "clearance") {
    return { sent: 0, skipped: 0, reason: "not_rescue_lot" };
  }

  if (!(await hasTable("restaurants"))) return { sent: 0, skipped: 0, reason: "no_restaurants_table" };

  const venuesRes = await db.execute(
    "SELECT id, owner_id, name, lat, lng FROM restaurants WHERE owner_id IS NOT NULL LIMIT 200",
  );
  const lotLat = lot.lat != null ? Number(lot.lat) : null;
  const lotLng = lot.lng != null ? Number(lot.lng) : null;
  let sent = 0;
  let skipped = 0;

  for (const venue of venuesRes.rows as Row[]) {
    const recipientUserId = String(venue.owner_id ?? "");
    if (!recipientUserId) {
      skipped++;
      continue;
    }
    let distanceKm: number | null = null;
    if (lotLat != null && lotLng != null && venue.lat != null && venue.lng != null) {
      distanceKm = Number(
        haversineKm(lotLat, lotLng, Number(venue.lat), Number(venue.lng)).toFixed(1),
      );
      if (distanceKm > settings.rescuePushRadiusKm) {
        skipped++;
        continue;
      }
    }

    const inserted = await db.execute({
      sql: `INSERT OR IGNORE INTO wholesale_rescue_notifications
            (id, lot_id, recipient_user_id, venue_id, distance_km, status)
            VALUES (?, ?, ?, ?, ?, 'sent')`,
      args: [newId("wrn"), lotId, recipientUserId, String(venue.id), distanceKm],
    });
    if ((inserted.rowsAffected ?? 0) === 0) {
      skipped++;
      continue;
    }

    await sendPushToUser(recipientUserId, {
      title: "Harvest Rescue deal nearby",
      body: `${String(lot.title)} available in ${String(lot.district)}${distanceKm != null ? ` (~${distanceKm} km)` : ""}.`,
      url: "/wholesale",
      tag: `offer-wholesale-rescue-${lotId}`,
      ttlSeconds: 60 * 60 * 6,
    }).catch(() => undefined);
    sent++;
  }

  return { sent, skipped };
}

/** Phase 2: Serialize a pooled MOQ row with live progress. */
export function serializePoolRow(row: Row): WholesalePool & ReturnType<typeof evaluatePoolProgress> {
  const pool: WholesalePool = {
    id: String(row.id),
    lotId: String(row.lot_id),
    targetQty: Number(row.target_qty ?? 1),
    pledgedQty: Number(row.pledged_qty ?? 0),
    unitPriceUgx: Number(row.unit_price_ugx ?? 0),
    status: String(row.status ?? "open") as WholesalePoolStatus,
    expiresAt: String(row.expires_at ?? ""),
    createdByUserId: String(row.created_by_user_id ?? ""),
    createdAt: String(row.created_at ?? ""),
    settledOrderId: row.settled_order_id != null ? String(row.settled_order_id) : null,
  };
  return { ...pool, ...evaluatePoolProgress(pool) };
}

/** Phase 2: Refund all pledged members of an expired/cancelled pool idempotently. */
export async function refundExpiredPool(
  poolId: string,
  environment: PlatformEnvironment,
  actorId?: string,
): Promise<{ refundedMembers: number; totalRefundedUgx: number }> {
  if (!(await hasTable("wholesale_pools")) || !(await hasTable("wholesale_pool_members"))) {
    return { refundedMembers: 0, totalRefundedUgx: 0 };
  }
  const membersRes = await db.execute({
    sql: "SELECT * FROM wholesale_pool_members WHERE pool_id = ? AND status = 'pledged'",
    args: [poolId],
  });
  let refundedMembers = 0;
  let totalRefundedUgx = 0;
  for (const m of membersRes.rows as Row[]) {
    const memberId = String(m.id);
    const buyerUserId = String(m.buyer_user_id);
    const amountUgx = Math.round(Number(m.amount_ugx ?? 0));
    if (amountUgx <= 0) continue;
    const tx = await postLedgerTransaction({
      kind: "wholesale_pool_refund",
      idempotencyKey: `wholesale-pool-refund:${memberId}`,
      environment,
      referenceType: "wholesale_pool",
      referenceId: poolId,
      description: `Refund for expired wholesale pool ${poolId}`,
      actorId,
      postings: [
        { ownerType: "platform", ownerId: "peebee", purpose: "wholesale_escrow", environment, amount: -amountUgx },
        { ownerType: "customer", ownerId: buyerUserId, purpose: "wallet", environment, amount: amountUgx },
      ],
      additionalStatements: [
        {
          sql: "UPDATE wholesale_pool_members SET status = 'refunded', refund_ledger_tx_id = ? WHERE id = ?",
          args: [`wholesale-pool-refund:${memberId}`, memberId],
        },
      ],
    });
    if (!tx.duplicate) {
      refundedMembers++;
      totalRefundedUgx += amountUgx;
    }
  }
  await db.execute({
    sql: "UPDATE wholesale_pools SET status = 'refunded', updated_at = datetime('now') WHERE id = ?",
    args: [poolId],
  });
  return { refundedMembers, totalRefundedUgx };
}

/** Phase 2: Stage a USSD or voice-note lot draft into `wholesale_lot_drafts`. */
export async function createLotDraft(input: {
  supplierUserId: string;
  channel: "ussd" | "voice";
  rawText?: string;
  voiceNoteKey?: string;
  parsed?: Record<string, unknown>;
}): Promise<{ ok: true; draftId: string; parsed: Record<string, unknown> } | { ok: false; error: string }> {
  if (!(await hasTable("wholesale_lot_drafts"))) {
    return { ok: false, error: "wholesale_lot_drafts table not migrated yet" };
  }
  let parsed = input.parsed;
  if (!parsed && input.rawText) {
    const res = parseUssdLotDraft(input.rawText);
    if (!res.ok) return { ok: false, error: res.error };
    parsed = res.draft;
  }
  if (!parsed) return { ok: false, error: "Either rawText or parsed draft payload is required." };

  const draftId = newId("wld");
  await db.execute({
    sql: `INSERT INTO wholesale_lot_drafts
          (id, supplier_user_id, channel, raw_text, voice_note_key, parsed_json, status)
          VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
    args: [draftId, input.supplierUserId, input.channel, input.rawText ?? null, input.voiceNoteKey ?? null, JSON.stringify(parsed)],
  });
  return { ok: true, draftId, parsed };
}
