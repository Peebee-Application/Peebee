import { db } from "../db/client.js";
import { cancelLaundry, conditionalTipReleased, settleLaundry } from "./laundry-pricing.js";
import { fromDb, type MoneyPlan, type Row } from "./service.js";
import { newId, newPin } from "../lib/ids.js";
import { hasColumn } from "../lib/schema.js";
import { getPlatformEnvironment, type PlatformEnvironment } from "../lib/settings.js";
import { notifyUser } from "../lib/webpush.js";
import { creditRiderWorkWallet } from "../wallet/rider-work-wallet.js";

/** Every laundry order is booked under this service, so the engine can tell them apart without a query. */
export const LAUNDRY_SERVICE_ID = "wsv_laundry_order";
export const isLaundryJob = (job: Row) => job.service_id === LAUNDRY_SERVICE_ID;

export async function laundryOrderFor(jobId: string): Promise<Row | null> {
  return ((await db.execute({ sql: "SELECT * FROM laundry_orders WHERE job_id = ?", args: [jobId] })).rows[0] as Row | undefined) ?? null;
}

/**
 * Who gets what when a delivered laundry order is paid out (or a dispute is ruled on).
 * - `refundUgx` is a dispute refund taken from the goods. A full refund returns everything held.
 * - Peebee's commission comes off the goods only. The rider share (both ride legs) is kept
 *   aside in `riderFeeUgx` for the rider payout; the provider never receives it.
 * - A conditional tip is paid only for an on-time delivery with no dispute, otherwise it goes back to the customer.
 */
export function planLaundrySettlement(
  job: Row,
  order: Row,
  provider: { userId: string },
  opts: { refundUgx: number; to: "settled" | "refunded"; disputed: boolean; now?: Date },
): { money: MoneyPlan[]; platformUgx: number; riderFeeUgx: number } {
  const held = Number(job.held_ugx);
  const customerId = String(job.customer_id);
  const goods = Number(order.goods_ugx);
  const fee = Number(order.fee_ugx);
  const note = String(job.service_name);

  if (opts.to === "refunded" || opts.refundUgx >= goods) {
    return { money: [{ kind: "refund", userId: customerId, amount: held, note: `Peebee Work refund — ${note}` }], platformUgx: 0, riderFeeUgx: 0 };
  }

  const goodsRefund = Math.max(0, Math.round(opts.refundUgx));
  const tipKind = String(order.tip_kind);
  const tipReleased =
    tipKind === "free" ||
    (tipKind === "conditional" && !!order.tip_promised_by &&
      conditionalTipReleased({ disputed: opts.disputed || goodsRefund > 0, deliveredAt: opts.now ?? new Date(), promisedBy: fromDb(String(order.tip_promised_by)) }));

  const s = settleLaundry({
    goodsUgx: goods - goodsRefund, commissionPercent: Number(job.commission_percent), customerRideUgx: Number(order.customer_ride_ugx),
    providerRideUgx: Number(order.provider_ride_ugx), tipUgx: Number(order.tip_ugx), tipReleased, feeUgx: fee,
    commissionTakenAtCheckout: order.commission_timing === "at_checkout",
  });
  return {
    money: [
      { kind: "refund", userId: customerId, amount: goodsRefund + s.tipRefundUgx, note: `Peebee Work refund — ${note}` },
      { kind: "payout", userId: provider.userId, amount: s.providerUgx, note: `Peebee Work earnings — ${note}` },
    ],
    // Peebee's total take on the order: commission on the goods plus the customer fee, whichever moment each was booked.
    platformUgx: s.commissionUgx + fee,
    riderFeeUgx: s.riderUgx,
  };
}

/** What a cancelled laundry order gives back, following the rule locked in at checkout. */
export function planLaundryCancel(job: Row, order: Row): { money: MoneyPlan[]; platformUgx: number } {
  const alreadyPaid = Number(order.pickup_rider_paid_ugx ?? 0) + Number(order.delivery_rider_paid_ugx ?? 0);
  const c = cancelLaundry({
    heldUgx: Number(job.held_ugx), commissionTakenAtCheckoutUgx: Number(order.commission_taken_ugx), feeUgx: Number(order.fee_ugx),
    rule: order.cancel_rule === "keep" ? "keep" : "refund",
  });
  const refund = Math.max(0, c.customerRefundUgx - alreadyPaid);
  return { money: [{ kind: "refund", userId: String(job.customer_id), amount: refund, note: `Peebee Work refund — ${job.service_name}` }], platformUgx: c.platformUgx + alreadyPaid };
}

/**
 * Creates a prepaid platform boda parcel for customer <-> laundry transit.
 * Marked escrow with a successful collection so a claimed rider goes to Shop
 * (the customer already paid this ride fee into the laundry hold). Failures
 * throw after one retry; a missing ride fee returns null (no leg to create).
 */
export async function createLaundryRiderLeg(input: {
  jobId: string;
  leg: "pickup" | "delivery";
  customerId: string;
  provider: { id: string; name: string; address?: string; lat?: number; lng?: number };
  customerAddress: string;
  customerArea?: string;
  customerLat?: number;
  customerLng?: number;
  returnAddress?: string;
  returnArea?: string;
  returnLat?: number;
  returnLng?: number;
  rideFeeUgx: number;
}): Promise<string | null> {
  if (input.rideFeeUgx <= 0) return null;

  const existing = await laundryOrderFor(input.jobId);
  const existingId = input.leg === "pickup" ? existing?.pickup_order_id : existing?.delivery_order_id;
  if (existingId) {
    const row = (await db.execute({ sql: "SELECT id FROM orders WHERE id = ? AND stage != 'Cancelled'", args: [String(existingId)] })).rows[0];
    if (row) return String(existingId);
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const orderId = await insertLaundryRiderLeg(input);
      notifyRidersOfLaundryLeg(orderId, input.leg).catch((err) => console.error("[laundry] rider notify failed:", err));
      return orderId;
    } catch (err) {
      lastError = err;
      console.error(`[laundry] failed to create ${input.leg} rider leg (attempt ${attempt + 1}):`, err);
    }
  }
  throw new Error("We couldn't send a rider for this laundry order. Try again.");
}

async function insertLaundryRiderLeg(input: Parameters<typeof createLaundryRiderLeg>[0]): Promise<string> {
  const environment = await getPlatformEnvironment();
  const orderId = newId("ord");
  const listId = newId("list");
  const pin = newPin();
  const isPickup = input.leg === "pickup";

  // Delivery goes back to the return address when the customer set a different one; otherwise the pickup address.
  const returnAddress = input.returnAddress?.trim() || input.customerAddress;
  const returnArea = input.returnArea ?? input.customerArea;
  const returnLat = input.returnLat ?? input.customerLat;
  const returnLng = input.returnLng ?? input.customerLng;

  const pickupAddress = isPickup ? input.customerAddress : (input.provider.address || "Laundry");
  const pickupArea = isPickup ? input.customerArea : undefined;
  const pickupLat = isPickup ? input.customerLat : input.provider.lat;
  const pickupLng = isPickup ? input.customerLng : input.provider.lng;

  const destAddress = isPickup ? (input.provider.address || "Laundry") : returnAddress;
  const destArea = isPickup ? undefined : returnArea;
  const destLat = isPickup ? input.provider.lat : returnLat;
  const destLng = isPickup ? input.provider.lng : returnLng;

  const title = isPickup ? `Laundry Pickup - Job ${input.jobId}` : `Laundry Return - Job ${input.jobId}`;
  await db.execute({
    sql: `INSERT INTO lists (id, title, customer_id, environment) VALUES (?, ?, ?, ?)`,
    args: [listId, title, input.customerId, environment],
  });

  const laundryCols = (await hasColumn("orders", "laundry_job_id")) && (await hasColumn("orders", "laundry_leg"));
  const cols = `id, list_id, customer_id, stage, type, currency, payment_rail, matching_mode, pin_code, delivery_fee, estimated_total, final_total,
              pickup_address, pickup_area, pickup_lat, pickup_lng, destination_address, destination_area, destination_lat, destination_lng, environment${laundryCols ? ", laundry_job_id, laundry_leg" : ""}`;
  const placeholders = laundryCols ? "?, ?, ?, 'Match', 'parcel', 'UGX', 'escrow', 'first_to_claim', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?" : "?, ?, ?, 'Match', 'parcel', 'UGX', 'escrow', 'first_to_claim', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?";
  const args: (string | number | null)[] = [
    orderId, listId, input.customerId, pin, input.rideFeeUgx, input.rideFeeUgx, input.rideFeeUgx,
    pickupAddress, pickupArea ?? null, pickupLat ?? null, pickupLng ?? null,
    destAddress, destArea ?? null, destLat ?? null, destLng ?? null,
    environment,
  ];
  if (laundryCols) args.push(input.jobId, input.leg);

  await db.execute({ sql: `INSERT INTO orders (${cols}) VALUES (${placeholders})`, args });

  await db.execute({
    sql: `INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES (?, ?, 'collection', 'wallet', ?, 'UGX', 'successful')`,
    args: [newId("pay"), orderId, input.rideFeeUgx],
  });

  const col = isPickup ? "pickup_order_id" : "delivery_order_id";
  await db.execute({ sql: `UPDATE laundry_orders SET ${col} = ? WHERE job_id = ?`, args: [orderId, input.jobId] });
  return orderId;
}

/** Open parcel legs for a laundry job — used when the job is cancelled. */
export async function cancelOpenLaundryLegs(jobId: string, actorId: string | null): Promise<void> {
  const order = await laundryOrderFor(jobId);
  if (!order) return;
  const ids = [order.pickup_order_id, order.delivery_order_id].filter(Boolean).map(String);
  if (!ids.length) return;
  const rows = (await db.execute({
    sql: `SELECT id, rider_id, stage FROM orders WHERE id IN (${ids.map(() => "?").join(",")}) AND stage NOT IN ('Settle', 'Cancelled')`,
    args: ids,
  })).rows as Row[];
  if (!rows.length) return;
  await db.execute({
    sql: `UPDATE orders SET stage = 'Cancelled', updated_at = datetime('now') WHERE id IN (${rows.map(() => "?").join(",")}) AND stage NOT IN ('Settle', 'Cancelled')`,
    args: rows.map((r) => r.id),
  });
  for (const row of rows) {
    if (row.rider_id) {
      notifyUser(String(row.rider_id), {
        title: "Laundry job cancelled",
        body: "This laundry trip is no longer needed.",
        url: `/jobs/${row.id}`,
        tag: `laundry-cancel-${row.id}`,
      }).catch((err) => console.error("[laundry] cancel rider notify failed:", err));
    }
  }
  void actorId;
}

/**
 * Pay the rider of a completed laundry leg from the ride fee already held on the job.
 * Idempotent: a second call after pickup_rider_paid_ugx / delivery_rider_paid_ugx is set is a no-op.
 */
export async function payLaundryRiderForLeg(jobId: string, leg: "pickup" | "delivery", environment: PlatformEnvironment): Promise<void> {
  const order = await laundryOrderFor(jobId);
  if (!order) return;
  const paidCol = leg === "pickup" ? "pickup_rider_paid_ugx" : "delivery_rider_paid_ugx";
  if (await hasColumn("laundry_orders", paidCol)) {
    if (Number(order[paidCol] ?? 0) > 0) return;
  }
  const orderId = leg === "pickup" ? order.pickup_order_id : order.delivery_order_id;
  if (!orderId) return;
  const parcel = (await db.execute({ sql: "SELECT id, rider_id, delivery_fee, estimated_total, stage FROM orders WHERE id = ?", args: [String(orderId)] })).rows[0] as Row | undefined;
  if (!parcel?.rider_id) return;
  const amount = Number(parcel.delivery_fee ?? parcel.estimated_total ?? 0);
  if (amount <= 0) return;

  const credited = await creditRiderWorkWallet(String(parcel.rider_id), amount, environment);
  if (credited == null) {
    console.error(`[laundry] could not credit ${leg} rider ${parcel.rider_id} for job ${jobId}`);
    return;
  }
  if (await hasColumn("laundry_orders", paidCol)) {
    await db.execute({ sql: `UPDATE laundry_orders SET ${paidCol} = ? WHERE job_id = ? AND ${paidCol} = 0`, args: [amount, jobId] });
  }
  if (String(parcel.stage) !== "Settle") {
    await db.execute({
      sql: "UPDATE orders SET stage = 'Settle', final_total = COALESCE(final_total, ?), updated_at = datetime('now') WHERE id = ? AND stage NOT IN ('Settle', 'Cancelled')",
      args: [amount, parcel.id],
    });
  }
  notifyUser(String(parcel.rider_id), {
    title: "Laundry trip paid",
    body: `UGX ${amount.toLocaleString("en-UG")} is in your work wallet.`,
    url: `/jobs/${parcel.id}`,
    tag: `laundry-paid-${parcel.id}`,
  }).catch((err) => console.error("[laundry] payout notify failed:", err));
}

/** Complete a laundry pickup parcel after the laundry confirms it received the bags (PIN). */
export async function confirmLaundryPickupHandover(jobId: string, pin: string, environment: PlatformEnvironment): Promise<{ ok: true } | { ok: false; error: string; message: string; status: 400 | 409 }> {
  const order = await laundryOrderFor(jobId);
  if (!order) return { ok: false, error: "not_found", message: "Job not found.", status: 409 };
  const orderId = order.pickup_order_id ? String(order.pickup_order_id) : null;
  if (!orderId) return { ok: true };
  const parcel = (await db.execute({ sql: "SELECT * FROM orders WHERE id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (!parcel) return { ok: false, error: "missing_leg", message: "The pickup rider job is missing. Try again in a moment.", status: 409 };
  if (["Handover", "Settle"].includes(String(parcel.stage))) {
    await payLaundryRiderForLeg(jobId, "pickup", environment);
    return { ok: true };
  }
  if (!["Deliver", "Arrived", "PickedUp"].includes(String(parcel.stage))) {
    return { ok: false, error: "rider_not_arrived", message: "Wait until the rider has arrived with the bags, then confirm.", status: 409 };
  }
  if (String(parcel.pin_code ?? "") !== pin) {
    return { ok: false, error: "pin_mismatch", message: "That code doesn't match. Ask the rider for the 4-digit code.", status: 400 };
  }
  const moved = await db.execute({
    sql: "UPDATE orders SET stage = 'Handover', updated_at = datetime('now') WHERE id = ? AND stage IN ('Deliver', 'Arrived', 'PickedUp')",
    args: [orderId],
  });
  if ((moved.rowsAffected ?? 0) !== 1) {
    return { ok: false, error: "wrong_stage", message: "This pickup just changed. Refresh and try again.", status: 409 };
  }
  await db.execute({
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Handover', 'Laundry confirmed bags received', NULL)",
    args: [newId("evt"), orderId],
  }).catch(() => undefined);
  await payLaundryRiderForLeg(jobId, "pickup", environment);
  return { ok: true };
}

export async function laundryBagCount(jobId: string): Promise<number> {
  const row = (await db.execute({
    sql: "SELECT COALESCE(SUM(count), 0) AS n FROM laundry_order_lines WHERE job_id = ? AND kind = 'package'",
    args: [jobId],
  })).rows[0] as Row | undefined;
  return Number(row?.n ?? 0);
}

/** Pickup and return points, using a distinct return address when the customer set one. */
export function laundryCustomerPoints(job: Row, order: Row): {
  pickup: { address: string; area?: string; lat?: number; lng?: number };
  return: { address: string; area?: string; lat?: number; lng?: number };
} {
  const pickup = {
    address: String(job.address ?? ""),
    area: job.area != null ? String(job.area) : undefined,
    lat: job.lat != null ? Number(job.lat) : undefined,
    lng: job.lng != null ? Number(job.lng) : undefined,
  };
  const retAddr = order.return_address != null && String(order.return_address).trim() ? String(order.return_address) : pickup.address;
  const same = retAddr === pickup.address && (order.return_lat == null || Number(order.return_lat) === pickup.lat);
  const ret = same
    ? pickup
    : {
        address: retAddr,
        area: order.return_area != null ? String(order.return_area) : pickup.area,
        lat: order.return_lat != null ? Number(order.return_lat) : pickup.lat,
        lng: order.return_lng != null ? Number(order.return_lng) : pickup.lng,
      };
  return { pickup, return: ret };
}

async function notifyRidersOfLaundryLeg(orderId: string, leg: "pickup" | "delivery"): Promise<void> {
  const riders = await db.execute({
    sql: "SELECT user_id FROM riders WHERE verified = 1 AND is_online = 1 LIMIT 40",
    args: [],
  });
  const title = leg === "pickup" ? "New laundry pickup" : "New laundry return";
  const body = leg === "pickup"
    ? "Bags are ready to collect from a customer and take to the laundry."
    : "Clean laundry is ready to take back to the customer.";
  await Promise.all(riders.rows.map((r) => notifyUser(String((r as Row).user_id), {
    title, body, url: `/jobs/${orderId}`, tag: `laundry-leg-${orderId}`,
  }).catch(() => undefined)));
}

export async function isLaundryPickupOrder(orderId: string): Promise<boolean> {
  const row = (await db.execute({ sql: "SELECT 1 FROM laundry_orders WHERE pickup_order_id = ?", args: [orderId] })).rows[0];
  return !!row;
}

export async function isLaundryDeliveryOrder(orderId: string): Promise<boolean> {
  const row = (await db.execute({ sql: "SELECT 1 FROM laundry_orders WHERE delivery_order_id = ?", args: [orderId] })).rows[0];
  return !!row;
}
