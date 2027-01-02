import {
  computeCorridorTransitCheck,
  splitRelayFreightByLeg,
  type WholesaleBusCorridor,
  type WholesaleRelayLegStatus,
  type WholesaleRelayLegType,
} from "@peebee/shared";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import type { PlatformEnvironment } from "../lib/settings.js";
import { postLedgerTransaction } from "../ledger/service.js";
import { getRelaySettings } from "../relay/settings.js";
import { generateHandoverPin } from "./service.js";
import { getWholesaleSettings } from "./settings.js";

type Row = Record<string, unknown>;

function mapCorridor(r: Row): WholesaleBusCorridor {
  return {
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    originDistrict: String(r.origin_district),
    destinationDistrict: String(r.destination_district),
    operatorName: String(r.operator_name),
    distanceKm: Number(r.distance_km ?? 0),
    avgSpeedKmh: Number(r.avg_speed_kmh ?? 45),
    dwellHours: Number(r.dwell_hours ?? 4),
    maxPayloadKg: Number(r.max_payload_kg ?? 1500),
    baseFeeUgx: Number(r.base_fee_ugx ?? 15000),
    perKgFeeUgx: Number(r.per_kg_fee_ugx ?? 300),
    active: Number(r.active ?? 1) === 1,
  };
}

export async function listBusCorridors(opts?: { activeOnly?: boolean }): Promise<WholesaleBusCorridor[]> {
  if (!(await hasTable("wholesale_bus_corridors"))) return [];
  const sql = opts?.activeOnly
    ? "SELECT * FROM wholesale_bus_corridors WHERE active = 1 ORDER BY name ASC"
    : "SELECT * FROM wholesale_bus_corridors ORDER BY name ASC";
  const res = await db.execute(sql);
  return (res.rows as Row[]).map(mapCorridor);
}

export async function quoteBusCorridor(input: {
  corridorId: string;
  weightKg: number;
  shelfLifeHours: number;
}) {
  if (!(await hasTable("wholesale_bus_corridors"))) return null;
  const ws = await getWholesaleSettings();
  const res = await db.execute({
    sql: "SELECT * FROM wholesale_bus_corridors WHERE id = ? LIMIT 1",
    args: [input.corridorId],
  });
  const row = res.rows[0] as Row | undefined;
  if (!row) return null;
  const corridor = mapCorridor(row);
  return {
    corridor,
    check: computeCorridorTransitCheck({
      corridor,
      weightKg: input.weightKg,
      shelfLifeHours: input.shelfLifeHours,
      defaultDwellHours: ws.busDefaultDwellHours,
    }),
  };
}

/** Create the 3 relay legs (`first_mile`, `linehaul_bus`, `last_mile`) for a wholesale relay order. */
export async function createWholesaleRelayLegs(orderId: string, totalFreightUgx: number) {
  if (!(await hasTable("wholesale_relay_legs"))) return [];
  const splits = splitRelayFreightByLeg(totalFreightUgx);
  const created: Array<{ id: string; legType: WholesaleRelayLegType; amountUgx: number; handoffPin: string }> = [];

  for (let i = 0; i < splits.length; i++) {
    const s = splits[i]!;
    const id = newId("wrl");
    const pin = generateHandoverPin();
    await db.execute({
      sql: `INSERT OR IGNORE INTO wholesale_relay_legs
            (id, order_id, leg_type, leg_order, amount_ugx, handoff_pin, status)
            VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
      args: [id, orderId, s.legType, i + 1, s.amountUgx, pin],
    });
    created.push({ id, legType: s.legType, amountUgx: s.amountUgx, handoffPin: pin });
  }
  return created;
}

/**
 * Release escrow for a single wholesale relay leg when both
 * `wholesale_relay_per_leg_settlement_enabled` and `relay_release_per_leg` are ON.
 */
export async function settleWholesaleRelayLeg(input: {
  legId: string;
  handoffPin: string;
  handoffPhotoKey?: string;
  handlerUserId: string;
  environment: PlatformEnvironment;
  actorId?: string;
}): Promise<{ ok: true; status: WholesaleRelayLegStatus; ledgerTxId: string | null } | { ok: false; error: string }> {
  if (!(await hasTable("wholesale_relay_legs"))) {
    return { ok: false, error: "wholesale_relay_legs table not migrated yet" };
  }
  const [ws, relay] = await Promise.all([getWholesaleSettings(), getRelaySettings()]);
  const res = await db.execute({
    sql: `SELECT l.*, o.status AS order_status, o.buyer_user_id
          FROM wholesale_relay_legs l
          LEFT JOIN wholesale_orders o ON o.id = l.order_id
          WHERE l.id = ? LIMIT 1`,
    args: [input.legId],
  });
  const leg = res.rows[0] as Row | undefined;
  if (!leg) return { ok: false, error: "Relay leg not found." };
  if (String(leg.status) === "settled") return { ok: false, error: "Relay leg already settled." };
  if (leg.handoff_pin_locked_at) return { ok: false, error: "Handoff PIN locked after too many invalid attempts." };
  const orderStatus = String(leg.order_status ?? "");
  if (!["escrow_funded", "preparing", "in_transit", "delivered"].includes(orderStatus)) {
    return { ok: false, error: "Parent wholesale order escrow is not funded." };
  }
  if (leg.buyer_user_id && String(leg.buyer_user_id) === input.handlerUserId) {
    return { ok: false, error: "Buyers cannot claim relay leg payouts on their own order." };
  }
  if (String(leg.handoff_pin) !== input.handoffPin.trim()) {
    const nextAttempts = Number(leg.handoff_pin_attempts ?? 0) + 1;
    await db.execute({
      sql: `UPDATE wholesale_relay_legs
            SET handoff_pin_attempts = ?, handoff_pin_locked_at = CASE WHEN ? >= 5 THEN datetime('now') ELSE handoff_pin_locked_at END
            WHERE id = ?`,
      args: [nextAttempts, nextAttempts, input.legId],
    });
    return { ok: false, error: nextAttempts >= 5 ? "Handoff PIN locked after 5 invalid attempts." : "Invalid handoff PIN." };
  }

  const amountUgx = Math.round(Number(leg.amount_ugx ?? 0));
  const shouldReleasePerLeg = ws.relayPerLegSettlementEnabled && relay.releasePerLeg && amountUgx > 0;

  if (!shouldReleasePerLeg) {
    await db.execute({
      sql: `UPDATE wholesale_relay_legs
            SET status = 'handed_over', handler_user_id = ?, handoff_photo_key = ?, handed_over_at = datetime('now')
            WHERE id = ?`,
      args: [input.handlerUserId, input.handoffPhotoKey ?? null, input.legId],
    });
    return { ok: true, status: "handed_over", ledgerTxId: null };
  }

  const idempotencyKey = `wholesale-relay-leg:${input.legId}`;
  const tx = await postLedgerTransaction({
    kind: "wholesale_relay_leg_settlement",
    idempotencyKey,
    environment: input.environment,
    referenceType: "wholesale_relay_leg",
    referenceId: input.legId,
    description: `Wholesale relay leg settlement (${String(leg.leg_type)})`,
    actorId: input.actorId,
    postings: [
      { ownerType: "platform", ownerId: "peebee", purpose: "wholesale_escrow", environment: input.environment, amount: -amountUgx },
      { ownerType: "provider", ownerId: input.handlerUserId, purpose: "wallet", environment: input.environment, amount: amountUgx },
    ],
    additionalStatements: [
      {
        sql: `UPDATE wholesale_relay_legs
              SET status = 'settled', handler_user_id = ?, handoff_photo_key = ?, settlement_ledger_tx_id = ?, handed_over_at = datetime('now'), settled_at = datetime('now')
              WHERE id = ?`,
        args: [input.handlerUserId, input.handoffPhotoKey ?? null, idempotencyKey, input.legId],
      },
    ],
  });

  return { ok: true, status: "settled", ledgerTxId: tx.id };
}
