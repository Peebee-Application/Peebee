import { finishBundleReturns } from "./bundle-issues.js";
import { assertListPurchasesReadyForDelivery, releaseListPurchases } from "../merchants/list-purchases.js";
import { releaseFoodMerchantPaymentOnSettlement } from "../merchants/service.js";
import { demoFoodRestaurant } from "@peebee/shared/demo-food";
import { getAttentionSettings } from "./attention.js";
import { primeDemoAccounts, ridersForThisWorld } from "../practice/people.js";
import { settleLoyalty } from "../marketplace/loyalty.js";
import { Hono, type Context } from "hono";
import { roadKm } from "../lib/road-distance.js";
import { z } from "zod";
import type { InArgs } from "@libsql/client";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { decideShoppingSubstitutions, isConcierge, orderTotal, proposeShoppingSubstitutions, settleLegacyShopping, shoppingFunding, ShoppingConflict, validateShoppingTotal } from "./shopping-integrity.js";
import { releaseLegacyReserve, combinedFare, quoteIssue, resolveIssue, reservedFare } from "./bundle-resolution.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { hasPermission, isAdminRole } from "@peebee/shared";
import { haversineKm } from "../lib/geo.js";
import { newId, newPin, newShareToken } from "../lib/ids.js";
import { passengerSchema, rideForOtherAvailable } from "../passengers/routes.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { consume, tooManyRequests } from "../lib/ratelimit.js";
import {
  getDeliverySettings,
  getLugandaAudioSettings,
  getMatchingSettings,
  getMaxOrderValue,
  getMonetizationSettings,
  getPlatformEnvironment,
  getRiderReserveSettings,
  getRideExtrasSettings,
  isServiceEnabled,
  type ServiceKey,
} from "../lib/settings.js";
import { servicePaused } from "../lib/service-gate.js";
import { isModuleLive } from "../lib/modules.js";
import { getRideTrackingSettings } from "../settings/ride-tracking.js";
import { computeCheckoutFees, isCashDepositOk, riderPayout } from "../lib/monetization.js";
import { notifyUser } from "../lib/webpush.js";
import { loadPeebeeThread } from "../wallet/alerts.js";
import { beyondRiderRange, currentVisibilityRadiusKm, effectiveVisibilityRadiusKm, orderMatchPoint, ownRangeKm, parseDbTimestamp, riderRangeKm } from "./matching.js";
import { redactOrder } from "./visibility.js";
import { assignAvailableRider, PAID_ESCROW } from "./assignment.js";
import { computeBidding, loadBiddingContext, validateBid } from "./bidding.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { inPractice } from "../db/practice-context.js";
import {
  MAX_STOPS_HARD,
  fareBand,
  insertStops,
  loadStops,
  offerSummary,
  rememberIdempotent,
  replayIdempotent,
  rideExtrasAvailable,
  type OrderStop,
  rideStopSchema,
  timestampMs,
  validateOffer,
  validateStops,
} from "./ride-extras.js";
import { findCarCandidate, isAmbulanceOrder, isCarOrder, settleCarBooking, stampCarBooking } from "../car/service.js";
import { isMoveCustodyActive } from "../car/move.js";
import { recordChauffeurEvent, retainedHire } from "../car/chauffeur.js";
import { isVipContract } from "../car/vip-fleet.js";
import { vipAdjustmentRoutes } from "../car/vip-adjustments.js";
import { getApplicantProfile } from "./applicant-profile.js";
import { buildLugandaListNarration, listAudioTextHash } from "./list-narration.js";
import { synthesizeLuganda } from "../speech/gemini.js";
import { isProSubscriptionCurrent } from "../riders/pro-subscription.js";
import type { MatchingMode, MobileMoneyNetwork } from "@peebee/shared";
import { CASH_PAID_NOTE, cashPaidEventId, paymentMethodEventId, roundFare } from "@peebee/shared";
import { cardSchema } from "../payments/card.js";
import type { PaymentNextAction } from "../payments/gateway.js";
import { snapshotTimeFees, getOrderTimeFees, cancelCustomerOrder, finishWaiting, closeWaiting } from "./time-fees.js";
import {
  initiateCollection,
  mobileMoneyNetworkLabel,
  paymentProviderErrorResponse,
  paymentProviderHttpStatus,
  UnsupportedNetworkError,
} from "../payments/service.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { appBaseUrl } from "../verify/service.js";
import { walletIsFrozen } from "../wallet/freeze.js";
import { payFromWallet, payFromWalletWithCredit } from "../wallet/service.js";
import { platformDiscountOf, releaseOffers, reserveOffers, resolveOrderOffer } from "../offers/service.js";
import { afterRideSettled, settleOffersForOrder } from "../offers/settle.js";
import { creditActiveWallet } from "../offers/incentives.js";
import { type CreditModule, type FareBreakdown } from "@peebee/shared";
import { agreedFarePatch, engineBodaFare, engineFare, saveFareBreakdown, withAgreedFare } from "../costing/fares.js";
import { extraCommissionFor, recordOrderSplit, takeExtraCommission, type SplitFacts } from "../costing/splits.js";
import { checkoutBreakdown, deliveryOrders } from "./checkout-breakdown.js";
import { taxipressPayRules } from "../taxipress/pay-rules.js";
import { bundleCheckoutQuote, fundBundle, notifyRiderOfCombinedDelivery, prepaidBundleGroup, unfundedBundleGroup, unpaidBundleGroup } from "./bundle-funding.js";
import {fundReturnOrder,returnGroupForOrder} from '../taxipress/returns.js';
import { stepSandboxCar } from "../car/sandbox-demo.js";
import { stepSandboxRelay } from "../relay/sandbox-demo.js";
import { isSubscriptionCurrent } from "../riders/subscription.js";
import { guestStageHook } from "../guest/notify.js";
import { isGuestOrder, guestReturnUrl } from "../guest/service.js";
import { getRelaySettings } from "../relay/settings.js";
import { randomInt } from "../lib/random.js";
import { insertRelayLegs, parcelPlanKey, planRelay, relayChargeFor, relayLegStatements, releaseUncollectedLastMileLeg, resolveLastMile, type RelayLastMile, type RelayMeet, relayAwaitingCollection, relayBlocksFinalSteps, relayPaysBeforeRider, relayView, settleRelayPayouts, type RelayPlan } from "../relay/service.js";
import {
  activateMerchantAllocationsForFundedOrder,
  refundUnusedOrderPrincipal,
  settleMerchantOrderFinancials,
} from "../merchants/service.js";

function paymentReturnUrl(orderId: string): string {
  return `${appBaseUrl("customer")}/orders/${orderId}/pay?payment_return=1`;
}

/** A TaxiPress order's Mobile Money callback lands on its ticket, which settles the payment. */
function taxipressReturnUrl(bookingId: string, orderId: string): string {
  return `${appBaseUrl("customer")}/ride/taxipress/ticket/${bookingId}?payment_return=1&order=${encodeURIComponent(orderId)}`;
}

export const orderRoutes = new Hono();
orderRoutes.route("/", vipAdjustmentRoutes);
orderRoutes.use("*", requireAuth);

type Row = Record<string, unknown>;

function formatAmount(n: number): string {
  return `UGX ${n.toLocaleString("en-UG")}`;
}

/** SQLite's own `datetime('now')` format — computed here (instead of just
 * writing it in SQL) so the same value can be reused on the in-memory
 * message objects handed back in the same response, without a re-read. */
function sqliteNow(): string {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

async function logEvent(orderId: string, stage: string, note: string, actorId: string) {
  await db.execute({
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, ?, ?, ?)",
    args: [newId("evt"), orderId, stage, note, actorId],
  });
  // Guests hear about their delivery's progress (no-op for every other order).
  void guestStageHook(orderId, stage);
}

async function getOrder(orderId: string): Promise<Row | undefined> {
  const supportsStoreId = (await hasColumn("orders", "store_id")) && (await hasTable("stores"));
  const storeFields = supportsStoreId ? ", st.name AS store_name, st.category AS store_category, st.address AS store_address" : "";
  const storeJoin = supportsStoreId ? "LEFT JOIN stores st ON st.id = o.store_id" : "";
  const res = await db.execute({
    sql: `SELECT o.*, c.name as customer_name, r.name as rider_name,
                 food.name AS restaurant_name, food_outlet.code AS restaurant_outlet_code,
                 food_outlet.name AS restaurant_outlet_name${storeFields}
          FROM orders o
          LEFT JOIN users c ON c.id = o.customer_id
          LEFT JOIN users r ON r.id = o.rider_id
          LEFT JOIN restaurants food ON food.id = o.restaurant_id
          LEFT JOIN merchant_outlets food_outlet ON food_outlet.id = food.outlet_id
          ${storeJoin}
          WHERE o.id = ?`,
    args: [orderId],
  });
  return res.rows[0] as Row | undefined;
}

async function touchOrder(orderId: string, fields: Record<string, unknown>) {
  const keys = Object.keys(fields);
  if (keys.length === 0) return;
  const setClause = keys.map((k) => `${k} = ?`).join(", ");
  await db.execute({
    sql: `UPDATE orders SET ${setClause}, updated_at = datetime('now') WHERE id = ?`,
    args: [...keys.map((k) => fields[k]), orderId] as unknown as InArgs,
  });
}

/** Throws a Response-shaped error the caller returns directly. */
class HttpError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409, message: string) {
    super(message);
  }
}

function assertCustomer(order: Row, userId: string) {
  if (order.customer_id !== userId) throw new HttpError(403, "Not your order");
}
function assertRider(order: Row, userId: string) {
  if (order.rider_id !== userId) throw new HttpError(403, "Not your assigned order");
}
async function assertOrderEnvironment(order: Row): Promise<void> {
  const currentEnv = await getPlatformEnvironment();
  const orderEnv = order.environment === "sandbox" ? "sandbox" : "live";
  if (orderEnv !== currentEnv) throw new HttpError(404, "not_found");
}

/**
 * Strips the handover PIN out of every order this router returns, for
 * everyone except the order's own customer (and admins).
 *
 * Done here rather than at each `c.json({ order })` because there are a
 * dozen of those and the next route someone adds would quietly leak it
 * again. The PIN is the customer's proof that they physically received the
 * goods — a rider who can read it can claim a handover that never happened,
 * which is the single thing the PIN exists to prevent.
 */
orderRoutes.use("*", async (c, next) => {
  await next();
  const user = c.get("user");
  if (!user || user.role === "admin") return;
  if (!c.res.headers.get("content-type")?.includes("application/json")) return;

  // Cheap check before the expensive one. This router also serves chat
  // history, which can be long and never contains a PIN — reading the text
  // and looking for the field beats parsing and re-serializing every
  // response just in case.
  const text = await c.res
    .clone()
    .text()
    .catch(() => "");
  if (!text.includes("pin_code") && !text.includes("share_token") && !text.includes("parcel_pickup_code")) return;

  let body: { order?: Row; orders?: Row[] } | null;
  try {
    body = JSON.parse(text) as { order?: Row; orders?: Row[] };
  } catch {
    return;
  }
  if (!body || typeof body !== "object") return;

  const strip = (order: Row | undefined) => {
    if (!order || order.customer_id === user.sub || !("pin_code" in order || "share_token" in order || "parcel_pickup_code" in order)) return order;
    const { pin_code: _pin, share_token: _share, parcel_pickup_code: _pickup, ...rest } = order;
    return rest;
  };

  const hadOrder = body.order !== undefined;
  const hadOrders = Array.isArray(body.orders);
  if (!hadOrder && !hadOrders) return;

  const next_ = {
    ...body,
    ...(hadOrder ? { order: strip(body.order) } : {}),
    ...(hadOrders ? { orders: (body.orders as Row[]).map((o) => strip(o) as Row) } : {}),
  };
  c.res = new Response(JSON.stringify(next_), c.res);
});

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

const createListSchema = z.object({
  parcelDraftKey: z.string().uuid().optional(),
  title: z.string().min(1).max(120).optional(),
  items: z
    .array(
      z.object({
        name: z.string().min(1).max(120),
        quantity: z.number().int().positive().default(1),
        unitCost: z.number().int().nonnegative().optional(),
        note: z.string().max(240).optional(),
      }),
    )
    .default([]),
});

orderRoutes.post("/lists", async (c) => {
  const user = c.get("user");
  const parsed = createListSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  if (parsed.data.parcelDraftKey) {
    const environment = await getPlatformEnvironment();
    const listId = `list_${parsed.data.parcelDraftKey.replaceAll("-", "")}`;
    const note = parsed.data.items[0]?.note?.trim() || null;
    const title = "Parcel delivery";
    await executeBatch([
      { sql: "INSERT INTO lists (id, customer_id, title, status, environment) VALUES (?, ?, ?, 'draft', ?) ON CONFLICT(id) DO NOTHING", args: [listId, user.sub, title, environment] },
      {
        sql: `INSERT INTO list_items (id,list_id,name,quantity,note)
              SELECT ?,id,'Parcel',1,? FROM lists WHERE id=? AND customer_id=? AND environment=? AND title=? AND status='draft'
              ON CONFLICT(id) DO NOTHING`,
        args: [`item_${parsed.data.parcelDraftKey.replaceAll("-", "")}`, note, listId, user.sub, environment, title],
      },
    ]);
    const row = (await db.execute({
      sql: `SELECT l.created_at,i.note FROM lists l LEFT JOIN list_items i ON i.list_id=l.id
            WHERE l.id=? AND l.customer_id=? AND l.environment=? AND l.title=?`, args: [listId,user.sub,environment,title],
    })).rows[0];
    if (!row || (row.note ?? null) !== note) return c.json({ error: "parcel_draft_conflict", message: "This parcel draft has different details." }, 409);
    return c.json({ id: listId, listId, title, status: "draft", itemCount: 1, createdAt: row.created_at, nextPath: `/orders/${listId}/create` }, 201);
  }
  const listId = newId("list");
  const title = parsed.data.title?.trim() || "New shopping list";
  await db.execute({
    sql: "INSERT INTO lists (id, customer_id, title, status, environment) VALUES (?, ?, ?, 'draft', ?)",
    args: [listId, user.sub, title, await getPlatformEnvironment()],
  });
  for (const item of parsed.data.items) {
    await db.execute({
      sql: "INSERT INTO list_items (id, list_id, name, quantity, unit_price, note) VALUES (?, ?, ?, ?, ?, ?)",
      args: [newId("item"), listId, item.name, item.quantity, item.unitCost ?? null, item.note ?? null],
    });
  }

  return c.json(
    {
      id: listId,
      listId,
      title,
      status: "draft",
      itemCount: parsed.data.items.length,
      createdAt: new Date().toISOString(),
      nextPath: `/orders/${listId}/create`,
    },
    201,
  );
});

orderRoutes.get("/lists/recent", async (c) => {
  const user = c.get("user");
  const limit = Math.max(1, Math.min(Number(c.req.query("limit") ?? "10") || 10, 50));
  const res = await db.execute({
    sql: `SELECT l.*, (SELECT COUNT(*) FROM list_items WHERE list_id = l.id) as item_count,
                 o.id as order_id, o.stage as order_stage, o.rider_id as rider_id, o.destination_area as destination_area,
                 r.first_name as rider_first_name, r.profile_photo_key as rider_photo_key,
                 u.name as rider_full_name
          FROM lists l
          LEFT JOIN orders o ON o.id = (SELECT id FROM orders WHERE list_id = l.id ORDER BY updated_at DESC LIMIT 1)
          LEFT JOIN riders r ON r.user_id = o.rider_id
          LEFT JOIN users u ON u.id = o.rider_id
          WHERE l.customer_id = ? AND l.environment = ? AND l.customer_hidden = 0 ORDER BY l.updated_at DESC LIMIT ?`,
    args: [user.sub, await getPlatformEnvironment(), limit],
  });
  return c.json({
    lists: res.rows.map((r) => {
      const fullName = (r.rider_full_name as string | null)?.trim();
      const riderFirstName = (r.rider_first_name as string | null) ?? (fullName ? fullName.split(/\s+/)[0] : null);
      return {
        id: r.id,
        listId: r.id,
        title: r.title,
        status: r.status,
        itemCount: r.item_count,
        updatedAt: r.updated_at,
        orderId: r.order_id ?? null,
        // A draft whose last order was cancelled — i.e. one that expired and can be resent.
        expired: r.status === "draft" && r.order_stage === "Cancelled",
        riderId: r.rider_id ?? null,
        riderFirstName: r.rider_id ? riderFirstName : null,
        riderHasPhoto: !!r.rider_photo_key,
        area: r.destination_area ?? null,
      };
    }),
  });
});

orderRoutes.get("/lists/:id", async (c) => {
  const id = c.req.param("id");
  const list = await db.execute({ sql: "SELECT * FROM lists WHERE id = ?", args: [id] });
  const row = list.rows[0];
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.customer_id !== c.get("user").sub) return c.json({ error: "forbidden" }, 403);
  const items = await db.execute({ sql: "SELECT * FROM list_items WHERE list_id = ?", args: [id] });
  // The cancelled order a draft can be resent from (job expiry), if any.
  const last = await db.execute({
    sql: "SELECT id, stage FROM orders WHERE list_id = ? ORDER BY updated_at DESC LIMIT 1",
    args: [id],
  });
  const resendOrderId = row.status === "draft" && last.rows[0]?.stage === "Cancelled" ? (last.rows[0].id as string) : null;
  return c.json({ list: row, items: items.rows, resendOrderId });
});

// ---------------------------------------------------------------------------
// Orders — create / read
// ---------------------------------------------------------------------------

/** A ride the customer booked for themself that has not been completed or cancelled (rides booked for someone else
 * are left out: that person is somewhere else, so it never stops the booker from riding). Returns its id. */
export async function activeOwnRide(customerId: string): Promise<string | null> {
  const forOther = (await hasColumn("orders", "passenger_name")) ? "AND (passenger_name IS NULL OR passenger_name = '')" : "";
  // Seat tickets (Taxipress, carpool) and rides booked for later are not "a ride coming to pick you up now".
  const skip: string[] = [];
  if (await hasTable("taxipress_bookings")) skip.push("NOT EXISTS (SELECT 1 FROM taxipress_bookings tb WHERE tb.order_id = orders.id)");
  if (await hasTable("carpool_seats")) skip.push("NOT EXISTS (SELECT 1 FROM carpool_seats cs WHERE cs.order_id = orders.id)");
  if ((await hasTable("car_bookings")) && (await hasColumn("car_bookings", "scheduled_for"))) skip.push("NOT EXISTS (SELECT 1 FROM car_bookings cb WHERE cb.order_id = orders.id AND cb.scheduled_for IS NOT NULL)");
  const row = (await db.execute({
    sql: `SELECT id FROM orders WHERE customer_id = ? AND is_ride = 1 AND stage NOT IN ('Settle', 'Cancelled')
          AND environment = (SELECT environment FROM lists WHERE id = orders.list_id) ${forOther} ${skip.map((s) => `AND ${s}`).join(" ")} ORDER BY created_at DESC LIMIT 1`,
    args: [customerId],
  })).rows[0] as Row | undefined;
  return row ? String(row.id) : null;
}

const createOrderSchema = z.object({
  listId: z.string(),
  type: z.enum(["shopping", "parcel"]).default("shopping"),
  /** A passenger ride ("call a rider to pick you up and take you
   * somewhere") rather than a goods parcel — only meaningful when
   * type is "parcel". See migrations/0039_ride_orders.sql. */
  isRide: z.boolean().optional(),
  pickupArea: z.string().max(120).optional(),
  pickupAddress: z.string().max(240).optional(),
  pickupLat: z.number().optional(),
  pickupLng: z.number().optional(),
  destinationArea: z.string().max(120).optional(),
  destinationAddress: z.string().max(240).optional(),
  destinationLat: z.number().optional(),
  destinationLng: z.number().optional(),
  paymentRail: z.enum(["escrow", "float"]).default("escrow"),
  estimatedTotal: z.number().int().nonnegative().optional(),
  expectedFare: z.number().int().nonnegative().optional(),
  /** A ride booked for someone else: the booker pays, this person rides. */
  passenger: passengerSchema.optional(),
  /** Boda rides only: ordered stops between pickup and destination (migration 0104). */
  stops: z.array(rideStopSchema).max(MAX_STOPS_HARD).optional(),
  /** Boda rides only: Name your fare — the customer's own price, within the band around the app's quote. */
  fareOffer: z.number().int().positive().max(100_000_000).optional(),
  /** A long parcel dropped at a petrol station: bring it to the door, or the customer collects it. */
  relayLastMile: z.enum(["door", "collect", "meet"]).optional(),
  /** With relayLastMile "meet": the stage on the route where the customer meets the matatu. */
  relayMeetStageId: z.string().max(80).optional(),
  /** A long goods parcel: by matatu relay (the default when one is offered) or one boda all the way. */
  deliveryMode: z.enum(["rider", "relay"]).optional(),
  parcelReview: z.object({
    amount: z.number().int().positive(),
    relayPlanKey: z.string().max(80).optional(),
    lastMile: z.enum(["door", "collect", "meet", "pending"]).optional(),
  }).optional(),
  /** Optional delegated recipient details for goods parcels (P1 recipient model). */
  parcelRecipient: z.object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().min(6).max(24).optional(),
  }).optional(),
  /** Optional package metadata for goods parcels (P1 metadata & handling). */
  parcelMeta: z.object({
    count: z.number().int().min(1).max(50).optional(),
    size: z.enum(["small", "medium", "large"]).optional(),
    weightKg: z.number().positive().max(200).optional(),
    fragile: z.boolean().optional(),
    handlingClass: z.string().trim().max(60).optional(),
    declaredValue: z.number().int().nonnegative().max(100_000_000).optional(),
    prohibitedAccepted: z.boolean().optional(),
  }).optional(),
});

orderRoutes.post("/orders", async (c) => {
  const parsed = createOrderSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  return createOrderFromInput(c, parsed.data);
});

/** Creates an order from an existing list — shared by POST /orders and
 * POST /orders/:id/resend so a resent order gets exactly the same pricing,
 * matching and time-fee snapshot as a fresh one. */
export async function createOrderFromInput(
  c: Context,
  d: z.infer<typeof createOrderSchema>,
  /** Set only by the Peebee Car booking route: the category fare replaces the
   * boda ride rate and the order uses the car matching mode. */
  car?: { fare: number; matchingMode: MatchingMode; matchingDeadlineAt?: string; /** Seat tickets and rides booked for later may sit beside an on-demand ride. */ allowConcurrent?: boolean; /** Keep the order out of rider matching until its service-specific reservation is attached. */ deferredMatching?: boolean; request?: { key: string; extra: ReadonlyArray<string | null>; bookingStatements?: (orderId: string) => DbStatement[] } },
) {
  const user = c.get("user");
  const currentEnv = await getPlatformEnvironment();
  const requestKey = car?.request?.key ?? (!car && c.req.path === "/v1/orders" ? c.req.header("Idempotency-Key")?.trim() : undefined);
  if (requestKey && requestKey.length > 120) return c.json({ error: "invalid_idempotency_key" }, 400);
  const digest = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))).map(byte => byte.toString(16).padStart(2,"0")).join("");
  const requestOrderId = requestKey ? `ord_${await digest(`${user.sub}:${currentEnv}:${requestKey}`)}` : null;
  const fingerprint = requestKey ? await digest(JSON.stringify(car?.request ? [d, car.request.extra] : d)) : null;
  const replayCreation = async () => {
    if (!requestOrderId) return null;
    const saved = await getOrder(requestOrderId);
    if (!saved) return null;
    const savedEnv = saved.environment === "sandbox" ? "sandbox" : "live";
    if (savedEnv !== currentEnv) return null;
    const event = (await db.execute({ sql: "SELECT 1 FROM order_events WHERE id=? AND order_id=?", args: [`create-request:${requestOrderId}:${fingerprint}`, requestOrderId] })).rows[0];
    return event ? c.json({ order: saved },200) : c.json({ error: "idempotency_key_reused", message: "This request key was already used for another order input." },409);
  };
  const replay = await replayCreation();
  if (replay) return replay;


  // An admin can switch a whole service off: no new orders of that kind
  // (anything already in flight carries on).
  const service: ServiceKey = d.type === "shopping" ? "shopping" : d.isRide ? "ride" : "parcel";
  if (!(await isServiceEnabled(service))) return servicePaused(c, service);
  // A boda ride (not a car booking) also needs the Boda module on.
  if (d.isRide && !car && !(await isModuleLive("ride.boda"))) return servicePaused(c, "ride");

  // One active ride at a time: a ride booked for the customer themself is on its way to pick them up, so a second
  // request could never find them. They must cancel it first. A ride booked for someone else doesn't count.
  // The automated practice world books one of every ride for the same demo customer, so it is exempt.
  if (d.isRide && !car?.allowConcurrent && !inPractice() && (await getMatchingSettings()).oneActiveRideEnabled) {
    const active = await activeOwnRide(user.sub);
    if (active) {
      return c.json({ error: "active_ride", orderId: active, message: "You already have a ride in progress. Cancel it first if you want to request another." }, 409);
    }
  }

  const list = await db.execute({
    sql: "SELECT * FROM lists WHERE id = ?",
    args: [d.listId],
  });
  const listRow = list.rows[0];
  if (!listRow) return c.json({ error: "list_not_found" }, 404);
  if (listRow.customer_id !== user.sub) return c.json({ error: "forbidden" }, 403);
  const listEnvironment = (listRow.environment as string | undefined) === "sandbox" ? "sandbox" : "live";
  if (listEnvironment !== currentEnv) return c.json({ error: "list_not_found" }, 404);

  // A parcel ride's cost is distance × the admin-set rate per km, computed
  // from pickup/destination coords whenever both were pinned on the map —
  // this always wins over any client-supplied estimate.
  //
  // Shopping orders have no pickup point (the "shop" is wherever the rider
  // goes), so there's no ride distance to price this way. The customer's own
  // estimate stands — but it becomes the amount escrow charges their mobile
  // money, so the server doesn't simply write down whatever arrived in the
  // request: it prefers the priced list when there is one, and refuses a
  // figure above the platform ceiling either way.
  let distanceKm: number | null = null;
  let fareBreakdown: FareBreakdown | null = null;
  let estimatedTotal = d.estimatedTotal ?? null;
  // The delivery-fee portion of estimatedTotal, stored separately since
  // substitutions/fee proposals only ever adjust the items portion — see
  // migrations/0025_order_delivery_fee.sql.
  let deliveryFee: number | null = null;
  const isRide = d.type === "parcel" && d.isRide === true;
  if (isRide && !car && (d.pickupLat == null || d.pickupLng == null || d.destinationLat == null || d.destinationLng == null)) {
    return c.json({ error: "invalid_coordinates", message: "Pin both pickup and destination on the map to request a ride." }, 400);
  }
  if (isRide && d.passenger && !(await rideForOtherAvailable())) {
    return c.json({ error: "feature_unavailable", message: "Booking a ride for someone else isn't available right now." }, 409);
  }
  // A goods parcel too far for one boda is relayed boda -> matatu -> boda,
  // each leg priced at its own rate (see ../relay/service.ts).
  let relayPlan: RelayPlan | null = null;
  let relayLastMile: RelayLastMile = "door";
  let relayMeet: RelayMeet | null = null;
  const stops = d.stops ?? [];
  const wantsExtras = stops.length > 0 || d.fareOffer != null;
  const extras = wantsExtras ? await getRideExtrasSettings() : null;
  if (wantsExtras) {
    if (!isRide || car) {
      return c.json({ error: "invalid_body", message: "Stops and fare offers are only for boda rides." }, 400);
    }
    const available = await rideExtrasAvailable();
    if ((stops.length > 0 && !available.stops) || (d.fareOffer != null && !available.offers)) {
      return c.json({ error: "feature_unavailable", code: "feature_unavailable", message: "This option isn't available yet. Book at the standard fare instead." }, 503);
    }
    const pickupPoint = d.pickupLat != null && d.pickupLng != null ? { lat: d.pickupLat, lng: d.pickupLng } : null;
    const destinationPoint = d.destinationLat != null && d.destinationLng != null ? { lat: d.destinationLat, lng: d.destinationLng } : null;
    const stopError = validateStops(stops, extras!.maxStops, pickupPoint, destinationPoint);
    if (stopError) return c.json({ error: "invalid_stops", message: stopError }, 400);
    if (d.fareOffer != null && (!pickupPoint || !destinationPoint)) {
      return c.json({ error: "invalid_body", message: "Pin the pickup and destination to name your fare." }, 400);
    }
  }
  let offer: { amount: number; quote: number } | null = null;
  if (car) {
    if (d.pickupLat != null && d.pickupLng != null && d.destinationLat != null && d.destinationLng != null) {
      distanceKm = haversineKm(d.pickupLat, d.pickupLng, d.destinationLat, d.destinationLng);
    }
    estimatedTotal = car.fare;
    deliveryFee = car.fare;
  } else if (d.type === "parcel") {
    if (d.pickupLat != null && d.pickupLng != null && d.destinationLat != null && d.destinationLng != null) {
      // A goods parcel is priced along the road (the quote uses the same); a ride keeps its own fare rules.
      distanceKm = isRide
        ? haversineKm(d.pickupLat, d.pickupLng, d.destinationLat, d.destinationLng)
        : await roadKm({ lat: d.pickupLat, lng: d.pickupLng }, { lat: d.destinationLat, lng: d.destinationLng });
    }
    const { deliveryRatePerKm, minimumDeliveryFee, rideRatePerKm, rideMinimumFare } = await getDeliverySettings();
    const rate = isRide ? rideRatePerKm : deliveryRatePerKm;
    const minimum = isRide ? rideMinimumFare : minimumDeliveryFee;
    // The rider still has to go collect and deliver the item (or carry the
    // passenger) even when pickup and destination are barely apart —
    // distance × rate is never allowed to round down toward a near-free ride.
    if (distanceKm != null) {
      // The fare engine (Admin → Pricing): distance bands, fuel and time-of-day multipliers, fees, then the minimum.
      if (isRide) {
        const quote = await engineBodaFare({ pickup: { lat: d.pickupLat!, lng: d.pickupLng! }, destination: { lat: d.destinationLat!, lng: d.destinationLng! }, stops }, { ratePerKm: rate, minimumFare: minimum }, extras?.stopFee ?? 0);
        distanceKm = quote.distanceKm;
        fareBreakdown = quote.breakdown;
      } else fareBreakdown = await engineFare({
        service: isRide ? "boda" : "parcel", rates: { ratePerKm: rate, minimumFare: minimum }, distanceKm,
        pickup: d.pickupLat != null && d.pickupLng != null ? { lat: d.pickupLat, lng: d.pickupLng } : null,
        dropoff: d.destinationLat != null && d.destinationLng != null ? { lat: d.destinationLat, lng: d.destinationLng } : null,
      });
      estimatedTotal = fareBreakdown.total;
    } else {
      estimatedTotal = roundFare(d.estimatedTotal ?? 0, minimum);
    }
    if (!isRide && distanceKm != null) {
      relayPlan = await planRelay(
        { lat: d.pickupLat!, lng: d.pickupLng!, name: d.pickupArea ?? d.pickupAddress },
        { lat: d.destinationLat!, lng: d.destinationLng!, name: d.destinationArea ?? d.destinationAddress },
        { tripKm: distanceKm },
      );
      // The customer may keep one boda all the way instead of the relay offered.
      if (relayPlan && d.deliveryMode === "rider") relayPlan = null;
      if (relayPlan) {
        if (d.paymentRail === "float") {
          return c.json({ error: "relay_requires_prepay", message: "Long-distance parcels are paid in the app, not in cash." }, 409);
        }
        ({ lastMile: relayLastMile, meet: relayMeet } = await resolveLastMile(relayPlan, d.relayLastMile, d.relayMeetStageId));
        estimatedTotal = relayChargeFor(relayPlan, relayLastMile);
      }
    }
    if (!isRide && d.parcelReview) {
      const review = d.parcelReview;
      const actualMode = relayPlan ? "relay" : "rider";
      const actualLastMile = relayMeet ? "meet" : relayLastMile;
      const reviewedMeet = review.lastMile !== "meet" || (relayMeet != null && relayMeet.id === d.relayMeetStageId);
      const planMatches = !relayPlan || (
        review.lastMile === actualLastMile && reviewedMeet &&
        review.relayPlanKey === await parcelPlanKey(relayPlan, (await getRelaySettings()).lastMileChoice === "order")
      );
      if (d.deliveryMode !== actualMode || review.amount !== estimatedTotal || !planMatches) {
        return c.json({ error: "parcel_quote_changed", message: "The parcel price or route changed. Review the latest quote and confirm again." }, 409);
      }
    }
    if (isRide && extras && d.fareOffer != null) {
      // Name your fare: the offer replaces the total, but only inside the fair band around the quote.
      const checked = validateOffer(d.fareOffer, fareBand(estimatedTotal, extras));
      if ("error" in checked) return c.json({ error: "offer_out_of_range", message: checked.error, band: fareBand(estimatedTotal, extras), quote: estimatedTotal }, 400);
      offer = { amount: checked.amount, quote: estimatedTotal };
      estimatedTotal = checked.amount;
      if (fareBreakdown) fareBreakdown = withAgreedFare(fareBreakdown, checked.amount);
    }
    if (isRide && d.expectedFare != null && d.expectedFare !== estimatedTotal) {
      return c.json({ error: "fare_changed", message: `The fare is now UGX ${estimatedTotal.toLocaleString("en-UG")}. Review it and confirm again.`, quote: estimatedTotal }, 409);
    }
    // A parcel ride (goods or passenger) has no items — its whole total IS the delivery fee.
    deliveryFee = estimatedTotal;
  } else if (d.type === "shopping") {
    const priced = await db.execute({
      sql: `SELECT COUNT(*) AS total, COUNT(unit_price) AS priced,
                   COALESCE(SUM(quantity * unit_price), 0) AS sum_priced
            FROM list_items WHERE list_id = ?`,
      args: [d.listId],
    });
    const row = priced.rows[0] as Row | undefined;
    const itemCount = Number(row?.total ?? 0);
    const pricedCount = Number(row?.priced ?? 0);
    const { shoppingDeliveryFee } = await getDeliverySettings();
    deliveryFee = roundFare(shoppingDeliveryFee);
    // Every item carries a price → the list itself is the quote, and the
    // client's separate estimate is redundant at best. Either way, the
    // flat delivery fee is added on top of the items cost.
    const itemsTotal = itemCount > 0 && pricedCount === itemCount ? Number(row?.sum_priced ?? 0) : (d.estimatedTotal ?? 0);
    estimatedTotal = itemsTotal + deliveryFee;
  }

  if (estimatedTotal != null) {
    const maxOrderValue = await getMaxOrderValue();
    if (estimatedTotal > maxOrderValue) {
      return c.json(
        {
          error: "order_value_too_high",
          message: `Orders are capped at ${formatAmount(maxOrderValue)}. Please split this into smaller orders.`,
        },
        400,
      );
    }
  }

  // Which matching mode governs this order: the customer's own standing
  // preference, if admin currently allows it — otherwise whichever mode
  // admin put first. Stamped once at creation so it can't shift mid-flight
  // if either setting changes later. nearest_window gets a short collection
  // window; customer_selects gets a longer safety-net deadline so the order
  // still resolves even if the customer never picks (see ./matching.js and
  // the /orders/:id/match auto-resolve logic).
  const { enabledModes, nearestWindowSeconds, maxAssignmentMinutes } = await getMatchingSettings();
  const userRow = await db.execute({ sql: "SELECT default_matching_mode FROM users WHERE id = ?", args: [user.sub] });
  const preferredMode = userRow.rows[0]?.default_matching_mode as MatchingMode | null | undefined;
  const matchingMode: MatchingMode = car
    ? car.matchingMode
    : preferredMode && enabledModes.includes(preferredMode)
      ? preferredMode
      : enabledModes[0];
  const matchingDeadlineAt = car?.matchingDeadlineAt ??
    (matchingMode === "nearest_window"
      ? new Date(Date.now() + nearestWindowSeconds * 1000).toISOString()
      : matchingMode === "customer_selects"
        ? new Date(Date.now() + maxAssignmentMinutes * 60 * 1000).toISOString()
        : null);

  const orderId = requestOrderId ?? newId("ord");
  // Inherits the list's own environment rather than re-reading whatever's
  // currently active — keeps a list+order pair consistent even if an admin
  // flips platform_environment in the gap between the two requests.
  const orderEnvironment = (listRow.environment as string | undefined) === "sandbox" ? "sandbox" : "live";
  const initialStage = car?.deferredMatching ? "Scheduled" : "Create";
  const supportsBundleHold = await hasColumn("orders", "delivery_bundle_hold");
  const holdForPickupChoice = supportsBundleHold && d.type === "shopping" && d.pickupLat != null && d.pickupLng != null ? 1 : 0;
  const creation = {
    sql: `INSERT INTO orders (
            id, list_id, customer_id, stage, type, payment_rail, estimated_total, delivery_fee,
            pickup_area, pickup_address, pickup_lat, pickup_lng,
            destination_area, destination_address, destination_lat, destination_lng, distance_km,
            matching_mode, matching_deadline_at, environment, is_ride${supportsBundleHold ? ",delivery_bundle_hold" : ""}
          )
          SELECT ${Array.from({ length: supportsBundleHold ? 22 : 21 }, () => "?").join(", ")}
          WHERE NOT EXISTS (SELECT 1 FROM orders WHERE list_id = ? AND stage NOT IN ('Cancelled','Settle'))`,
    args: [
      orderId,
      d.listId,
      user.sub,
      initialStage,
      d.type,
      d.paymentRail,
      estimatedTotal,
      deliveryFee,
      d.pickupArea ?? null,
      d.pickupAddress ?? null,
      d.pickupLat ?? null,
      d.pickupLng ?? null,
      d.destinationArea ?? null,
      d.destinationAddress ?? null,
      d.destinationLat ?? null,
      d.destinationLng ?? null,
      distanceKm,
      matchingMode,
      matchingDeadlineAt,
      orderEnvironment,
      isRide ? 1 : 0,
      ...(supportsBundleHold ? [holdForPickupChoice] : []),
      d.listId,
    ],
  };
  let createdOrder: { rowsAffected: number };
  try {
    if (requestOrderId) {
      const reviewedParcel = d.type === "parcel" && !isRide && d.parcelReview != null;
      const reviewedLegs = reviewedParcel && relayPlan ? await relayLegStatements(orderId, relayPlan, relayLastMile, relayMeet) : [];
      const changes = await executeBatch([
        creation, requireChangedRow,
        { sql: "INSERT INTO order_events(id,order_id,stage,note,actor_id) VALUES(?,?,'Create','Order created',?)", args: [`create-request:${requestOrderId}:${fingerprint}`,orderId,user.sub] },
        ...(car?.request?.bookingStatements?.(orderId) ?? []),
        ...reviewedLegs,
        ...(reviewedParcel ? [{ sql: "UPDATE lists SET status='active', updated_at=datetime('now') WHERE id=?", args: [d.listId] }] : []),
      ]);
      createdOrder = { rowsAffected: changes[0] };
    } else createdOrder = await db.execute(creation);
  } catch (error) {
    const replay = await replayCreation();
    if (replay) return replay;
    const active = await db.execute({sql:"SELECT 1 FROM orders WHERE list_id=? AND stage NOT IN ('Cancelled','Settle')",args:[d.listId]});
    if (!active.rows.length) throw error;
    createdOrder = { rowsAffected: 0 };
  }
  if (!createdOrder.rowsAffected) {
    const active = await db.execute({ sql: "SELECT id FROM orders WHERE list_id=? AND stage NOT IN ('Cancelled','Settle') LIMIT 1", args: [d.listId] });
    return c.json({ error: "active_order", orderId: active.rows[0]?.id, message: "This list already has an active order. Open it to continue." }, 409);
  }
  await db.execute({
    sql: "UPDATE lists SET status = 'active', updated_at = datetime('now') WHERE id = ?",
    args: [d.listId],
  });
  if (!requestOrderId) await logEvent(orderId, initialStage, car?.deferredMatching ? "Scheduled service order created" : "Order created", user.sub);
  if (d.type === "parcel" && !isRide && (await hasColumn("orders", "parcel_pickup_code"))) {
    const pickupCode = String(100000 + randomInt(900000));
    await db.execute({
      sql: `UPDATE orders SET parcel_pickup_code = ?, parcel_custody_state = 'pending_pickup',
            parcel_recipient_name = ?, parcel_recipient_phone = ?, parcel_metadata_json = ?
            WHERE id = ?`,
      args: [
        pickupCode,
        d.parcelRecipient?.name ?? null,
        d.parcelRecipient?.phone ?? null,
        d.parcelMeta ? JSON.stringify(d.parcelMeta) : null,
        orderId,
      ],
    });
  }
  await saveFareBreakdown(orderId, fareBreakdown);
  if (relayPlan) {
    if (!requestOrderId || !d.parcelReview) await insertRelayLegs(orderId, relayPlan, relayLastMile, relayMeet);
    await logEvent(
      orderId,
      "Create",
      relayPlan.dropMode === "station"
        ? relayMeet
          ? `Relay delivery by boda and matatu (${relayPlan.direction}); customer meets the matatu at ${relayMeet.name}`
          : `Relay delivery by boda and matatu (${relayPlan.direction}) to ${relayPlan.station?.name}${relayLastMile === "door" ? ", then boda to the door" : ""}`
        : `Relay delivery by boda, matatu (${relayPlan.direction}) and boda`,
      user.sub,
    );
  }
  await snapshotTimeFees(orderId, deliveryFee ?? estimatedTotal ?? 0, isRide && await isVipContract(orderId, orderEnvironment));

  if (stops.length > 0) {
    await insertStops(orderId, stops);
    await logEvent(orderId, "Create", `Ride with ${stops.length} stop${stops.length === 1 ? "" : "s"} on the way`, user.sub);
  }
  if (offer && extras) {
    await db.execute({
      sql: "UPDATE orders SET fare_offer = ?, fare_offer_quote = ?, fare_offer_expires_at = ? WHERE id = ?",
      args: [offer.amount, offer.quote, new Date(Date.now() + extras.offerTtlMinutes * 60_000).toISOString(), orderId],
    });
    await logEvent(orderId, "Create", `Customer offers ${formatAmount(offer.amount)} (app fare ${formatAmount(offer.quote)})`, user.sub);
  }

  // Booking for someone else: only for passenger rides, only while the admin
  // switch is on and its migration is applied. Anything else ignores it.
  if (isRide && d.passenger && (await rideForOtherAvailable())) {
    await db.execute({
      sql: "UPDATE orders SET passenger_name = ?, passenger_phone = ?, share_token = ? WHERE id = ?",
      args: [d.passenger.name, d.passenger.phone, newShareToken(), orderId],
    });
  }

  const order = await getOrder(orderId);
  return c.json({ order }, 201);
}

/** Resend an order that expired (or otherwise went back to a draft): makes a
 * new order from the same list with the same type, route and payment rail.
 * Only the customer's own order, only while its list is a draft and nothing
 * else is running for that list. */
orderRoutes.post("/orders/:id/resend", async (c) => {
  const user = c.get("user");
  const old = await getOrder(c.req.param("id"));
  if (!old) return c.json({ error: "not_found" }, 404);
  if (old.customer_id !== user.sub) return c.json({ error: "forbidden" }, 403);
  if (old.stage !== "Cancelled") return c.json({ error: "not_resendable", message: "Only an expired order can be resent." }, 409);

  const list = await db.execute({ sql: "SELECT status FROM lists WHERE id = ?", args: [String(old.list_id)] });
  if (list.rows[0]?.status !== "draft") {
    return c.json({ error: "not_resendable", message: "This order can't be resent." }, 409);
  }
  const running = await db.execute({
    sql: "SELECT 1 FROM orders WHERE list_id = ? AND stage != 'Cancelled' LIMIT 1",
    args: [String(old.list_id)],
  });
  if (running.rows.length > 0) return c.json({ error: "already_resent", message: "This order was already resent." }, 409);

  const isRide = old.is_ride === 1 || old.is_ride === true;
  // A multi-stop ride goes out again with the same stops, at the standard fare
  // (an old offer would be priced against an old quote).
  const oldStops = isRide && Number(old.stop_count ?? 0) > 0 ? await loadStops(String(old.id)) : [];
  const response = await createOrderFromInput(c, {
    stops: oldStops.length ? oldStops.map((stop) => ({ area: stop.area ?? undefined, address: stop.address ?? undefined, lat: stop.lat, lng: stop.lng })) : undefined,
    listId: String(old.list_id),
    type: old.type === "parcel" ? "parcel" : "shopping",
    isRide: isRide || undefined,
    pickupArea: (old.pickup_area as string | null) ?? undefined,
    pickupAddress: (old.pickup_address as string | null) ?? undefined,
    pickupLat: (old.pickup_lat as number | null) ?? undefined,
    pickupLng: (old.pickup_lng as number | null) ?? undefined,
    destinationArea: (old.destination_area as string | null) ?? undefined,
    destinationAddress: (old.destination_address as string | null) ?? undefined,
    destinationLat: (old.destination_lat as number | null) ?? undefined,
    destinationLng: (old.destination_lng as number | null) ?? undefined,
    paymentRail: old.payment_rail === "float" ? "float" : "escrow",
    passenger: old.passenger_name && old.passenger_phone ? { name: String(old.passenger_name), phone: String(old.passenger_phone) } : undefined,
    // Shopping: the items part of the old total (the delivery fee is added again).
    estimatedTotal:
      old.type === "shopping" && old.estimated_total != null
        ? Math.max(0, Number(old.estimated_total) - Number(old.delivery_fee ?? 0))
        : undefined,
  });
  // A spoken list lives on the order, not the list — carry it over.
  if (response.status === 201 && old.voice_note_key) {
    const created = (await response.clone().json()) as { order?: { id?: string } };
    if (created.order?.id) await touchOrder(created.order.id, { voice_note_key: old.voice_note_key as string });
  }
  // Photos too: same list, so their item links still hold. Skipped until migration 0163 is applied.
  if (response.status === 201 && (await orderPhotosAvailable())) {
    const created = (await response.clone().json()) as { order?: { id?: string } };
    const newOrderId = created.order?.id;
    if (newOrderId) {
      const photos = await db.execute({ sql: "SELECT r2_key, note, list_item_id, position FROM order_photos WHERE order_id = ? ORDER BY position", args: [String(old.id)] });
      for (const p of photos.rows) {
        await db.execute({
          sql: "INSERT INTO order_photos (id, order_id, r2_key, note, list_item_id, position) VALUES (?, ?, ?, ?, ?, ?)",
          args: [newId("oph"), newOrderId, p.r2_key, p.note, p.list_item_id, p.position],
        });
      }
    }
  }
  return response;
});

/** Places this customer has recently had orders sent to (rides, parcels,
 * shopping and food alike), newest first and de-duplicated — the "Recently
 * gone to" list in the location picker. Cancelled orders don't count. */
orderRoutes.get("/orders/recent-places", async (c) => {
  const user = c.get("user");
  const res = await db.execute({
    sql: `SELECT destination_area AS area, destination_address AS address,
                 destination_lat AS lat, destination_lng AS lng, MAX(created_at) AS last_at
          FROM orders
          WHERE customer_id = ? AND stage != 'Cancelled'
            AND (destination_address IS NOT NULL OR destination_area IS NOT NULL)
          GROUP BY LOWER(COALESCE(destination_address, destination_area))
          ORDER BY last_at DESC LIMIT 8`,
    args: [user.sub],
  });
  return c.json({ places: res.rows });
});

orderRoutes.get("/orders/active", async (c) => {
  const user = c.get("user");
  const ridesOnly = c.req.query("scope") === "ride";
  const supportsFood = await hasColumn("orders", "restaurant_id") && await hasTable("restaurants");
  const supportsStore = await hasColumn("orders", "store_id") && await hasTable("stores");
  const activeOrderSort = await hasColumn("orders", "delivery_bundle_id")
    ? "CASE WHEN o.delivery_bundle_id=o.id THEN 0 ELSE 1 END,o.updated_at DESC"
    : "o.updated_at DESC";
  const res = await db.execute({
    sql: `SELECT o.*, u.name as customer_name, rider.name AS rider_name,
                 (SELECT COUNT(*) FROM list_items li WHERE li.list_id=o.list_id) AS item_count
                 ${supportsFood ? ", food.name AS restaurant_name" : ""}
                 ${supportsStore ? ", store.name AS store_name, store.category AS store_category" : ""}
          FROM orders o
          LEFT JOIN users u ON u.id = o.customer_id
          LEFT JOIN users rider ON rider.id=o.rider_id
          ${supportsFood ? "LEFT JOIN restaurants food ON food.id=o.restaurant_id" : ""}
          ${supportsStore ? "LEFT JOIN stores store ON store.id=o.store_id" : ""}
          WHERE o.customer_id = ? AND o.stage NOT IN ('Settle', 'Cancelled') AND o.environment = ?
          ${ridesOnly ? "AND o.is_ride = 1" : ""}
          ORDER BY ${activeOrderSort} LIMIT 1`,
    args: [user.sub, await getPlatformEnvironment()],
  });
  const activeOrder = res.rows[0] ?? null;
  if (!activeOrder) return c.json({ activeOrder: null, pendingFeeProposal: null });

  // Surfaced here too (not just on the order's own detail page) so the
  // home screen can flag a pending rider fee proposal without the customer
  // having to open the order first — see components/home/FeeProposalCard.
  const counterKinds = await hasColumn("fee_proposals", "kind");
  const proposalRes = await db.execute({
    sql: `SELECT * FROM fee_proposals WHERE order_id = ? AND status = 'pending' ${counterKinds ? "AND kind = 'adjust'" : ""} ORDER BY created_at DESC LIMIT 1`,
    args: [activeOrder.id as string],
  });
  return c.json({
    activeOrder,
    pendingFeeProposal: proposalRes.rows[0] ?? null,
    ...(await rideExtrasFor(activeOrder as Row)),
  });
});

orderRoutes.get("/orders/bundle-candidates", requireRole("customer"), async (c) => {
  if (!await hasColumn("orders", "delivery_bundle_id") || !await hasColumn("orders", "delivery_bundle_hold")) return c.json({ orders: [] });
  const res = await db.execute({
    sql: `SELECT o.id,o.restaurant_id,o.pickup_lat,o.pickup_lng,o.pickup_address,o.destination_lat,o.destination_lng,
                 o.delivery_fee,o.estimated_total,o.delivery_bundle_id,r.name AS restaurant_name
          FROM orders o LEFT JOIN restaurants r ON r.id=o.restaurant_id
          WHERE o.customer_id=? AND o.environment=? AND o.type='shopping' AND o.stage='Create'
            AND o.rider_id IS NULL AND o.delivery_bundle_id IS NULL AND o.delivery_bundle_hold=1 AND o.created_at>datetime('now','-30 minutes')
            AND o.pickup_lat IS NOT NULL AND o.pickup_lng IS NOT NULL
            AND o.destination_lat IS NOT NULL AND o.destination_lng IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id)
          ORDER BY o.created_at DESC LIMIT 5`,
    args: [c.get("user").sub, await getPlatformEnvironment()],
  });
  return c.json({ orders: res.rows });
});

orderRoutes.post("/orders/:id/bundle-window/close", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try { assertCustomer(order, user.sub); }
  catch (e) { if (e instanceof HttpError) return c.json({ error: e.message }, e.status); throw e; }
  if (!await hasColumn("orders", "delivery_bundle_hold")) return c.json({ error: "bundles_unavailable" }, 409);
  if (order.delivery_bundle_hold !== 1 || order.rider_id || order.stage !== "Create") return c.json({ error: "bundle_window_closed", message: "This order is already moving forward." }, 409);
  await db.execute({ sql: "UPDATE orders SET delivery_bundle_hold=0,updated_at=datetime('now') WHERE id=? AND customer_id=? AND stage='Create' AND rider_id IS NULL", args: [id, user.sub] });
  return c.json({ ok: true });
});

orderRoutes.get("/orders/:id", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  let order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub && order.rider_id !== user.sub && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }
  const currentEnv = await getPlatformEnvironment();
  const orderEnv = order.environment === "sandbox" ? "sandbox" : "live";
  const authorizedHistoricalRead = user.role === "admin" && hasPermission(isAdminRole(user.adminRole) ? user.adminRole : null, "payments.manage") && c.req.query("historical") === "1";
  if (orderEnv !== currentEnv && !authorizedHistoricalRead) {
    return c.json({ error: "not_found" }, 404);
  }
  // A sandbox relay parcel: the demo riders, matatu and station take their next step as it's watched.
  if (order.environment === "sandbox" && order.type === "parcel" && (await stepSandboxRelay(id).catch(() => null))) {
    order = (await getOrder(id)) ?? order;
  }
  // A sandbox car ride: the demo drivers take it and play each driver step as it's watched.
  if (order.environment === "sandbox" && order.is_ride && (await stepSandboxCar(id).catch(() => null))) {
    order = (await getOrder(id)) ?? order;
  }

  const bundlesAvailable = await hasColumn("orders", "delivery_bundle_id");
  const bundleIssues = order.delivery_bundle_id && await hasTable("bundle_delivery_issues")
    ? (await db.execute({ sql: "SELECT i.id, i.order_id, i.kind, i.item_id, li.name AS item_name, i.unavailable_quantity, i.detail, i.status, i.updated_at, i.no_response_action, i.created_at FROM bundle_delivery_issues i JOIN orders issue_order ON issue_order.id=i.order_id LEFT JOIN list_items li ON li.id=i.item_id WHERE i.bundle_id=? AND issue_order.customer_id=? AND issue_order.environment=? AND i.status IN ('pending','waiting') ORDER BY i.created_at", args: [String(order.delivery_bundle_id), String(order.customer_id), String(order.environment)] })).rows
    : [];
  const [items, events, substitutions, payments, rating, feeProposals, bundleStops] = await Promise.all([
    db.execute({ sql: "SELECT * FROM list_items WHERE list_id = ?", args: [order.list_id as string] }),
    db.execute({ sql: "SELECT * FROM order_events WHERE order_id = ? ORDER BY created_at ASC", args: [id] }),
    db.execute({ sql: "SELECT * FROM substitutions WHERE order_id = ? ORDER BY created_at ASC", args: [id] }),
    db.execute({ sql: "SELECT * FROM payments WHERE order_id = ? ORDER BY created_at ASC", args: [id] }),
    db.execute({ sql: "SELECT rating, comment, recommended FROM order_ratings WHERE order_id = ?", args: [id] }),
    db.execute({
      sql: `SELECT * FROM fee_proposals WHERE order_id = ? ${(await hasColumn("fee_proposals", "kind")) ? "AND kind = 'adjust'" : ""} ORDER BY created_at ASC`,
      args: [id],
    }),
    bundlesAvailable && order.delivery_bundle_id
      ? db.execute({ sql: `SELECT o.id,o.stage,o.pickup_address,o.pickup_lat,o.pickup_lng,COALESCE(r.name,o.pickup_area) AS restaurant_name,mo.name AS outlet_name${await hasTable("bundle_pickup_confirmations") ? ", EXISTS(SELECT 1 FROM bundle_pickup_confirmations pc WHERE pc.order_id=o.id AND pc.rider_id=o.rider_id AND pc.valid=1) AS collected" : ""}
                          FROM orders o LEFT JOIN restaurants r ON r.id=o.restaurant_id LEFT JOIN merchant_outlets mo ON mo.id=r.outlet_id
                          WHERE o.delivery_bundle_id=? ORDER BY CASE WHEN o.id=? THEN 0 ELSE 1 END,o.created_at,o.id`, args: [String(order.delivery_bundle_id), id] })
      : Promise.resolve({ rows: [] }),
  ]);

  return c.json({
    order: redactOrder(order, user),
    items: items.rows,
    events: events.rows,
    substitutions: substitutions.rows,
    payments: payments.rows,
    rating: rating.rows[0] ?? null,
    feeProposals: feeProposals.rows,
    bundleStops: bundleStops.rows,
    protectedFare: order.store_id && user.role==="rider" ? await reservedFare(id) : 0,
    bundleIssues,
    timeFees: await getOrderTimeFees(order, { customerInitiated: true }),
    relay: await relayView(order, user.sub),
    ...(await rideExtrasFor(order, order.customer_id === user.sub)),
  });
});

// ---------------------------------------------------------------------------
// Voice note — spoken context a typed list can miss (units, brand, exactly
// which shelf/shop). Attached by the customer, playable by whoever can
// already see the order.
// ---------------------------------------------------------------------------

const MAX_VOICE_NOTE_BYTES = 10 * 1024 * 1024;
const ALLOWED_VOICE_NOTE_MIME = new Set(["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"]);

orderRoutes.post("/orders/:id/voice-note", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    assertCustomer(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }

  const form = await c.req.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof File)) return c.json({ error: "missing_audio" }, 400);
  if (!ALLOWED_VOICE_NOTE_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type" }, 400);
  if (file.size > MAX_VOICE_NOTE_BYTES) return c.json({ error: "file_too_large" }, 400);

  const ext = extensionForMime(file.type, "webm");
  const key = `orders/${id}/voice-note.${ext}`;
  const bucket = getR2Bucket();
  await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });

  await touchOrder(id, { voice_note_key: key });
  await logEvent(id, order.stage as string, "Customer attached a voice note", user.sub);

  return c.json({ order: await getOrder(id) });
});

orderRoutes.get("/orders/:id/voice-note", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub && order.rider_id !== user.sub && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) {
    return c.json({ error: "not_found" }, 404);
  }
  const key = order.voice_note_key as string | null;
  if (!key) return c.json({ error: "not_found" }, 404);

  const bucket = getR2Bucket();
  const object = await bucket.get(key);
  if (!object) return c.json({ error: "not_found" }, 404);

  return new Response(object.body, {
    headers: uploadResponseHeaders(object.httpMetadata?.contentType, "audio/webm"),
  });
});

// ---------------------------------------------------------------------------
// Order photos — pictures the customer attaches so the rider buys exactly the
// right thing (the empty pack, a label, a screenshot). Uploaded first (so the
// app can show progress and retry before the order exists), then attached to
// the order. Same visibility as the voice note: customer, assigned rider, admin.
// Needs migration 0163_order_photos.sql; until it's applied, config reports
// unavailable and the app hides the photos tile.
// ---------------------------------------------------------------------------

export const ORDER_PHOTOS_MAX = 4;
const MAX_ORDER_PHOTO_BYTES = 6 * 1024 * 1024;
const ORDER_PHOTO_NOTE_MAX = 80;
const ORDER_PHOTO_UPLOADS_PER_HOUR = 40;
const ALLOWED_ORDER_PHOTO_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

/** The bytes decide what the file is, not the browser's claim. */
function detectImage(bytes: Uint8Array): { ext: string; type: string } | null {
  const startsWith = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (startsWith(0xff, 0xd8, 0xff)) return { ext: "jpg", type: "image/jpeg" };
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return { ext: "png", type: "image/png" };
  if (startsWith(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return { ext: "webp", type: "image/webp" };
  }
  return null;
}

async function orderPhotosAvailable(): Promise<boolean> {
  return hasTable("order_photos");
}

/** Validates and stores one image under the customer's own upload prefix; returns its key or an error response. */
async function storeOrderPhoto(c: Context, userId: string, file: unknown, prefix: string): Promise<{ key: string } | Response> {
  if (!(file instanceof File)) return c.json({ error: "missing_file", message: "Choose a photo." }, 400);
  if (file.size > MAX_ORDER_PHOTO_BYTES) return c.json({ error: "file_too_large", message: "Photos can be up to 6 MB." }, 400);
  if (!ALLOWED_ORDER_PHOTO_MIME.has(baseMimeType(file.type))) {
    return c.json({ error: "unsupported_file_type", message: "Use a JPEG, PNG or WebP photo." }, 400);
  }
  const limit = await consume(`order-photos:${userId}`, ORDER_PHOTO_UPLOADS_PER_HOUR, 60 * 60);
  if (!limit.allowed) return tooManyRequests(c, limit, "You've uploaded a lot of photos — please try again later.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectImage(bytes);
  if (!detected) return c.json({ error: "unsupported_file_type", message: "That file isn't a valid photo." }, 400);
  const key = `${prefix}/${crypto.randomUUID()}.${detected.ext}`;
  await getR2Bucket().put(key, bytes, { httpMetadata: { contentType: detected.type } });
  return { key };
}

function canSeeOrder(order: Row, user: { sub: string; role: string }) {
  return order.customer_id === user.sub || order.rider_id === user.sub || user.role === "admin";
}

orderRoutes.get("/order-photos/config", async (c) => {
  return c.json({ available: await orderPhotosAvailable(), maxPhotos: ORDER_PHOTOS_MAX, maxMb: MAX_ORDER_PHOTO_BYTES / (1024 * 1024), noteMax: ORDER_PHOTO_NOTE_MAX });
});

/** Step 1: upload a photo before the order exists. Returns a key to attach later. */
orderRoutes.post("/order-photos/uploads", async (c) => {
  const user = c.get("user");
  if (!(await orderPhotosAvailable())) return c.json({ error: "photos_unavailable", message: "Photos aren't available yet." }, 503);
  const form = await c.req.formData().catch(() => null);
  const stored = await storeOrderPhoto(c, user.sub, form?.get("file"), `order-photos/${user.sub}`);
  if (stored instanceof Response) return stored;
  return c.json({ key: stored.key }, 201);
});

const attachPhotosSchema = z.object({
  photos: z
    .array(
      z.object({
        key: z.string().min(1).max(200),
        note: z.string().max(ORDER_PHOTO_NOTE_MAX).optional(),
        /** Position of the linked item in the list as it was sent to POST /lists. */
        itemIndex: z.number().int().min(0).max(500).optional(),
      }),
    )
    .min(1)
    .max(ORDER_PHOTOS_MAX),
});

type OrderPhotoRow = { id: string; note: string | null; list_item_id: string | null; position: number };

async function listOrderPhotos(orderId: string): Promise<OrderPhotoRow[]> {
  const res = await db.execute({
    sql: "SELECT id, note, list_item_id, position FROM order_photos WHERE order_id = ? ORDER BY position, created_at",
    args: [orderId],
  });
  return res.rows.map((r) => ({ id: String(r.id), note: (r.note as string | null) ?? null, list_item_id: (r.list_item_id as string | null) ?? null, position: Number(r.position) }));
}

/** Step 2: attach uploaded photos to the order (JSON), or — for a guest whose
 * sign-in only exists once the order does — upload and attach one photo in a
 * single multipart request (fields: file, note?, itemIndex?). */
orderRoutes.post("/orders/:id/photos", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  if (!(await orderPhotosAvailable())) return c.json({ error: "photos_unavailable", message: "Photos aren't available yet." }, 503);
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub) return c.json({ error: "forbidden" }, 403);

  let entries: Array<{ key: string; note?: string; itemIndex?: number }>;
  if ((c.req.header("content-type") ?? "").includes("multipart/form-data")) {
    const form = await c.req.formData().catch(() => null);
    const stored = await storeOrderPhoto(c, user.sub, form?.get("file"), `order-photos/${user.sub}`);
    if (stored instanceof Response) return stored;
    const note = String(form?.get("note") ?? "").trim().slice(0, ORDER_PHOTO_NOTE_MAX);
    const rawIndex = form?.get("itemIndex");
    const itemIndex = rawIndex != null && rawIndex !== "" && Number.isInteger(Number(rawIndex)) ? Number(rawIndex) : undefined;
    entries = [{ key: stored.key, note: note || undefined, itemIndex }];
  } else {
    const parsed = attachPhotosSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    entries = parsed.data.photos;
    // Only photos this customer uploaded can be attached.
    for (const p of entries) {
      if (!p.key.startsWith(`order-photos/${user.sub}/`) || p.key.includes("..")) return c.json({ error: "forbidden", message: "That photo isn't yours." }, 403);
    }
  }

  const existing = await listOrderPhotos(id);
  if (existing.length + entries.length > ORDER_PHOTOS_MAX) {
    return c.json({ error: "too_many_photos", message: `You can attach up to ${ORDER_PHOTOS_MAX} photos.` }, 400);
  }
  const items = await db.execute({ sql: "SELECT id FROM list_items WHERE list_id = ? ORDER BY rowid", args: [order.list_id as string] });
  const itemIds = items.rows.map((r) => String(r.id));
  const bucket = getR2Bucket();
  let position = existing.length;
  for (const p of entries) {
    if (bucket.head && !(await bucket.head(p.key))) return c.json({ error: "not_found", message: "That photo didn't finish uploading. Try again." }, 404);
    await db.execute({
      sql: "INSERT INTO order_photos (id, order_id, r2_key, note, list_item_id, position) VALUES (?, ?, ?, ?, ?, ?)",
      args: [newId("oph"), id, p.key, p.note?.trim() || null, p.itemIndex != null ? itemIds[p.itemIndex] ?? null : null, position++],
    });
  }
  await logEvent(id, order.stage as string, `Customer attached ${entries.length} photo${entries.length === 1 ? "" : "s"}`, user.sub);
  return c.json({ photos: await listOrderPhotos(id) }, 201);
});

orderRoutes.get("/orders/:id/photos", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (!canSeeOrder(order, user)) return c.json({ error: "forbidden" }, 403);
  if (!(await orderPhotosAvailable())) return c.json({ photos: [], available: false });
  return c.json({ photos: await listOrderPhotos(id), available: true });
});

orderRoutes.get("/orders/:id/photos/:photoId", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (!canSeeOrder(order, user)) return c.json({ error: "forbidden" }, 403);
  if (!(await orderPhotosAvailable())) return c.json({ error: "not_found" }, 404);
  const row = (await db.execute({ sql: "SELECT r2_key FROM order_photos WHERE id = ? AND order_id = ?", args: [c.req.param("photoId"), id] })).rows[0];
  if (!row) return c.json({ error: "not_found" }, 404);
  const object = await getR2Bucket().get(String(row.r2_key));
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, {
    headers: { ...uploadResponseHeaders(object.httpMetadata?.contentType, "image/jpeg"), "Cache-Control": "private, max-age=3600" },
  });
});

// ---------------------------------------------------------------------------
// Luganda list audio — reads a rider's own preferred voice (see
// riders.preferred_lug_voice, set in apps/rider's account settings) the
// shopping list, for a rider who isn't comfortable reading the typed list
// themselves. Cached in R2 per order; regenerated whenever the list
// contents or the rider's chosen voice change. See ../speech/gemini.ts and
// ./list-narration.ts.
// ---------------------------------------------------------------------------

orderRoutes.get("/orders/:id/list-audio", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub && order.rider_id !== user.sub && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) {
    return c.json({ error: "not_found" }, 404);
  }

  const lugandaSettings = await getLugandaAudioSettings();
  if (!lugandaSettings.enabled) return c.json({ error: "feature_disabled" }, 404);

  let voice = lugandaSettings.defaultVoice;
  let riderRow: Row | undefined;
  if (order.rider_id) {
    const riderRes = await db.execute({
      sql: "SELECT preferred_lug_voice, pro_status, pro_paid_through FROM riders WHERE user_id = ?",
      args: [order.rider_id as string],
    });
    riderRow = riderRes.rows[0] as Row | undefined;
    const preferred = riderRow?.preferred_lug_voice as string | null | undefined;
    if (preferred) voice = preferred;
  }
  if (lugandaSettings.requiresPro && !isProSubscriptionCurrent(riderRow ?? {})) {
    return c.json({ error: "pro_required", message: "Listening to lists in Luganda now requires a Pro subscription." }, 403);
  }

  const itemsRes = await db.execute({ sql: "SELECT * FROM list_items WHERE list_id = ?", args: [order.list_id as string] });
  const items = itemsRes.rows as Row[];
  // Hashes the raw item data rather than the built narration text, since
  // building it now involves network calls (per-item name translation) —
  // this lets the cache check happen before any of that runs.
  const market = Boolean(order.market_id);
  const textHash = listAudioTextHash(items, voice, lugandaSettings.translateMode, market);

  const bucket = getR2Bucket();
  if (order.list_audio_key && order.list_audio_text_hash === textHash) {
    const cached = await bucket.get(order.list_audio_key as string);
    if (cached) {
      return new Response(cached.body, { headers: uploadResponseHeaders(cached.httpMetadata?.contentType, "audio/wav") });
    }
  }

  const lugandaText = await buildLugandaListNarration(items, lugandaSettings.translateMode, market);
  const audio = await synthesizeLuganda(lugandaText, voice);
  const key = `orders/${id}/list-audio-gemini-${voice}.wav`;
  await bucket.put(key, audio, { httpMetadata: { contentType: "audio/wav" } });
  await touchOrder(id, { list_audio_voice: voice, list_audio_key: key, list_audio_text_hash: textHash });

  return new Response(audio, { headers: uploadResponseHeaders("audio/wav", "audio/wav") });
});

// ---------------------------------------------------------------------------
// Matching preference — a customer's standing choice of how riders get
// assigned to their orders (see ../lib/settings.js for the admin-side
// enable/disable and MatchingMode in @peebee/shared for the three modes).
// Only takes effect for whichever modes admin currently has enabled; a
// preference for a mode that's since been disabled falls back silently to
// admin's first enabled mode at order-creation time.
// ---------------------------------------------------------------------------

const matchingPreferenceSchema = z.object({
  defaultMatchingMode: z.enum(["first_to_claim", "nearest_window", "customer_selects"]).nullable(),
});

orderRoutes.put("/me/matching-preference", async (c) => {
  const user = c.get("user");
  const parsed = matchingPreferenceSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  await db.execute({
    sql: "UPDATE users SET default_matching_mode = ?, updated_at = datetime('now') WHERE id = ?",
    args: [parsed.data.defaultMatchingMode, user.sub],
  });

  return c.json({ defaultMatchingMode: parsed.data.defaultMatchingMode });
});

/** Stops + Name-your-fare state for a ride, for its customer (and the rider's stops). */
async function rideExtrasFor(order: Row, isCustomer = true): Promise<{ rideStops?: OrderStop[]; fareOffer?: unknown; fareCounters?: unknown[] }> {
  const out: { rideStops?: OrderStop[]; fareOffer?: unknown; fareCounters?: unknown[] } = {};
  if (Number(order.stop_count ?? 0) > 0) out.rideStops = await loadStops(String(order.id));
  if (order.fare_offer != null) {
    const settings = await getRideExtrasSettings();
    out.fareOffer = offerSummary(order, settings);
    if (isCustomer && order.stage === "Create" && !order.rider_id) out.fareCounters = await openCounters(String(order.id));
  }
  return out;
}

/** Riders' counters to a customer's offer that are still waiting for an answer. */
async function openCounters(orderId: string): Promise<Row[]> {
  const res = await db.execute({
    sql: `SELECT fp.id, fp.proposed_total AS amount, fp.previous_total AS offer, fp.rider_id, fp.expires_at, fp.created_at,
                 u.name AS rider_name, r.verified AS rider_verified,
                 (SELECT ROUND(AVG(orr.rating), 1) FROM order_ratings orr WHERE orr.rider_id = fp.rider_id) AS rider_rating
          FROM fee_proposals fp
          LEFT JOIN users u ON u.id = fp.rider_id
          LEFT JOIN riders r ON r.user_id = fp.rider_id
          WHERE fp.order_id = ? AND fp.kind = 'counter' AND fp.status = 'pending'
          ORDER BY fp.proposed_total ASC, fp.created_at ASC`,
    args: [orderId],
  });
  const now = Date.now();
  return (res.rows as Row[])
    .filter((row) => !(timestampMs(row.expires_at) <= now))
    .map((row) => ({
      ...row,
      // First name only, like the open-job feed does the other way round.
      rider_name: typeof row.rider_name === "string" ? row.rider_name.trim().split(/\s+/)[0] : null,
    }));
}

// ---------------------------------------------------------------------------
// Match
// ---------------------------------------------------------------------------

/**
 * Assigns a rider atomically (conditional UPDATE — loses the race harmlessly
 * if someone else got there first) and logs it. Shared by every path that
 * can end in an assignment: the first_to_claim auto-poll and claim button,
 * the nearest_window auto-resolve, and the customer_selects pick.
 */
/** Assigns a rider who passed the claim checks (also used by the sandbox relay demo for its own riders). */
export async function assignRider(
  id: string,
  order: Row,
  riderId: string,
  riderName: string,
  outOfRange: boolean,
): Promise<boolean> {
  if (order.is_ride && await isVipContract(id, String(order.environment))) return false;
  if (await isBundleWindowOpen(order)) return false;
  // An order already paid (a relay paid before any rider, or a paid order whose
  // rider cancelled) goes straight to Shop: assignAvailableRider decides that in
  // the same statement, so the escrow already held is never asked for again.
  const nextStage = order.payment_rail === "float" ? "Shop" : "Match";
  const assigned = await assignAvailableRider(id, riderId, nextStage, outOfRange, String(order.environment));
  if (!assigned) return false;
  const prepaid = order.payment_rail === "escrow" &&
    (await db.execute({ sql: "SELECT stage FROM orders WHERE id = ?", args: [id] })).rows[0]?.stage === "Shop";

  if (await hasColumn("orders", "delivery_bundle_id") && order.delivery_bundle_id) {
    const bundled = await db.execute({
      sql: "SELECT id FROM orders WHERE delivery_bundle_id=? AND id!=? AND rider_id IS NULL AND stage IN ('Create','Match') AND environment=?",
      args: [String(order.delivery_bundle_id), id, String(order.environment)],
    });
    const bundleOrderIds = (bundled.rows as Row[]).map((row) => String(row.id));
    if (bundleOrderIds.length) {
      await executeBatch(bundleOrderIds.map((bundleOrderId) => ({
        sql: `UPDATE orders SET rider_id=?,stage=CASE WHEN ${PAID_ESCROW} THEN 'Shop' ELSE ? END,matched_out_of_range=?,updated_at=datetime('now') WHERE id=? AND delivery_bundle_id=? AND rider_id IS NULL AND stage IN ('Create','Match') AND environment=? AND EXISTS(SELECT 1 FROM orders anchor WHERE anchor.id=? AND anchor.rider_id=?)`,
        args: [riderId, nextStage, outOfRange ? 1 : 0, bundleOrderId, String(order.delivery_bundle_id), String(order.environment), id, riderId],
      })));
      if (order.funds_model === "merchant_allocations_v1") {
        await executeBatch(bundleOrderIds.map((bundleOrderId) => ({
          sql: "INSERT OR IGNORE INTO rider_order_locks (rider_id,order_id,environment) VALUES (?,?,?)",
          args: [riderId, bundleOrderId, String(order.environment)],
        })));
      }
      for (const bundleOrderId of bundleOrderIds) {
        await db.execute({ sql: "UPDATE chat_messages SET rider_id=? WHERE order_id=? AND rider_id IS NULL", args: [riderId, bundleOrderId] });
        await logEvent(bundleOrderId, "Match", `Combined delivery assigned to rider ${riderName}`, riderId);
        if (order.payment_rail === "float") await logEvent(bundleOrderId, "Fund", "Cash rail — rider fronting funds, no payment needed upfront", riderId);
        await startPrepaidOrder(bundleOrderId, riderId);
      }
      await notifyRiderOfCombinedDelivery(id);
    }
  }

  if (order.funds_model === "merchant_allocations_v1") {
    await db.execute({
      sql: "INSERT OR IGNORE INTO rider_order_locks (rider_id, order_id, environment) VALUES (?, ?, ?)",
      args: [riderId, id, String(order.environment)],
    });
  }

  // Anything the customer sent before a rider existed was stored with a null
  // rider_id, and every chat query since works off the customer/rider pair —
  // so without this those messages drop out of the conversation the moment
  // it gets a second participant, which is exactly when someone would look
  // for them. Adopt them into the thread that just formed.
  await db.execute({
    sql: "UPDATE chat_messages SET rider_id = ? WHERE order_id = ? AND rider_id IS NULL",
    args: [riderId, id],
  });

  await logEvent(
    id,
    "Match",
    outOfRange ? `Matched with rider ${riderName} (out of normal range)` : `Matched with rider ${riderName}`,
    riderId,
  );
  if (order.payment_rail === "float") {
    await logEvent(id, "Fund", "Cash rail — rider fronting funds, no payment needed upfront", riderId);
  }
  if (prepaid) await startPrepaidOrder(id, riderId);
  if (await isCarOrder(id)) await stampCarBooking(id, riderId);
  return true;
}

/** A paid order just got its rider: start the merchant allocations its payment was waiting on. */
async function startPrepaidOrder(orderId: string, riderId: string): Promise<void> {
  const current = (await db.execute({ sql: "SELECT stage, payment_rail, is_ride FROM orders WHERE id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (current?.stage !== "Shop" || current.payment_rail !== "escrow") return;
  try {
    await activateMerchantAllocationsForFundedOrder(orderId);
  } catch (error) {
    console.error("Could not start merchant allocations for a paid order on assignment", orderId, error);
  }
  await logEvent(orderId, "Shop", current.is_ride ? "Already paid — ride started" : "Already paid — shopping started", riderId);
}

/**
 * Finds the best rider to auto-assign right now, exactly the way the
 * original single-mode matcher did: nearest rider within the currently-open
 * staged-radius tier, falling back (once every tier's had its turn) to a
 * same-area match or any available rider. Used as first_to_claim's auto-poll
 * backstop, and as the nearest_window / customer_selects safety net once
 * their deadline passes with no (or no usable) applicants.
 */
async function findAutoMatchCandidate(
  id: string,
  order: Row,
): Promise<{ riderId: string; riderName: string; outOfRange: boolean } | null> {
  if (await isSecondaryBundleOrder(id, order)) return null;
  // Name your fare: riders accept the customer's price themselves — nobody is
  // auto-assigned to a fare they never agreed to.
  if (order.fare_offer != null) return null;
  // A car ride is only ever offered to drivers of its vehicle category.
  if (await isCarOrder(id)) return findCarCandidate(id, order);
  const { serviceRangeKm, riderVisibilityRangeKm } = await getDeliverySettings();
  const matchPoint = orderMatchPoint(order);
  const visibleRadiusKm = await effectiveVisibilityRadiusKm(order);
  const fullyOpen = visibleRadiusKm == null;
  const ownRangeColumn = (await hasColumn("riders", "visibility_range_km")) ? ", r.visibility_range_km" : "";

  // Skips a lapsed subscriber entirely when one's required — auto-match
  // never hands work to a rider who couldn't have claimed it themselves.
  const subscriptionGate = (await getMonetizationSettings()).subscriptionEnabled
    ? "AND r.subscription_status = 'active' AND r.subscription_paid_through >= datetime('now')"
    : "";
  await primeDemoAccounts();
  const eligible = await db.execute({
    sql: `SELECT u.id, u.name, r.stage_lat, r.stage_lng, r.area${ownRangeColumn} FROM riders r JOIN users u ON u.id = r.user_id
          WHERE r.verified = 1 AND r.is_online = 1 AND u.id <> ? AND ${ridersForThisWorld("r.user_id")}
          ${subscriptionGate}
          AND u.id NOT IN (
            SELECT rider_id FROM orders WHERE rider_id IS NOT NULL AND stage NOT IN ('Settle', 'Cancelled') AND environment = ?
          )
          AND u.id NOT IN (SELECT rider_id FROM order_rider_exclusions WHERE order_id = ?)`,
    args: [String(order.customer_id), order.environment as string, id],
  });

  let nearestKnown: { row: Row; distanceKm: number } | null = null;
  const unknownLocation: Row[] = [];
  for (const row of eligible.rows as Row[]) {
    const riderLat = row.stage_lat as number | null;
    const riderLng = row.stage_lng as number | null;
    if (matchPoint && riderLat != null && riderLng != null) {
      const distanceKm = haversineKm(matchPoint.lat, matchPoint.lng, riderLat, riderLng);
      if (!fullyOpen && distanceKm > (visibleRadiusKm as number)) continue; // not their turn yet
      if (beyondRiderRange(distanceKm, ownRangeKm(row.visibility_range_km, riderVisibilityRangeKm))) continue; // past their range
      if (!nearestKnown || distanceKm < nearestKnown.distanceKm) nearestKnown = { row, distanceKm };
    } else {
      unknownLocation.push(row);
    }
  }

  if (nearestKnown) {
    return { riderId: nearestKnown.row.id as string, riderName: nearestKnown.row.name as string, outOfRange: nearestKnown.distanceKm > serviceRangeKm };
  }
  if (fullyOpen || !matchPoint) {
    const area = order.destination_area as string | null;
    const candidate = (area ? unknownLocation.find((row) => row.area === area) : undefined) ?? unknownLocation[0];
    if (candidate) {
      return { riderId: candidate.id as string, riderName: candidate.name as string, outOfRange: !area || candidate.area !== area };
    }
  }
  return null;
}

async function isSecondaryBundleOrder(id: string, order: Row): Promise<boolean> {
  if (!order.delivery_bundle_id || !await hasColumn("orders", "delivery_bundle_id")) return false;
  return String(order.delivery_bundle_id) !== id;
}

async function isBundleWindowOpen(order: Row): Promise<boolean> {
  if (!await hasColumn("orders", "delivery_bundle_hold") || Number(order.delivery_bundle_hold) !== 1) return false;
  const active = await db.execute({ sql: "SELECT 1 FROM orders WHERE id=? AND created_at>datetime('now','-30 minutes')", args: [String(order.id)] });
  if (active.rows.length) return true;
  await db.execute({ sql: "UPDATE orders SET delivery_bundle_hold=0 WHERE id=? AND delivery_bundle_hold=1", args: [String(order.id)] });
  return false;
}

orderRoutes.post("/orders/:id/match", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertCustomer(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  // Normally an unmatched order is in "Create". A funded order whose rider
  // cancelled is left in "Match" with rider_id cleared instead of being
  // rewound to "Create" — that would re-expose the funding step even though
  // the customer already paid — so it's matchable again too.
  const canMatch = order.stage === "Create" || (order.stage === "Match" && !order.rider_id);
  if (!canMatch) {
    return c.json({ error: "invalid_stage", message: `Cannot match from stage ${order.stage}` }, 409);
  }
  if (await isBundleWindowOpen(order)) return c.json({ error: "bundle_window_open", message: "Choose whether to add another pickup or continue with this order first." }, 409);

  const mode = order.matching_mode as MatchingMode;
  // A live order is only ever given to a rider who said yes (claimed it, or applied and was chosen) — unless the admin
  // allows automatic assignment. Live ambulance dispatches ALWAYS require independent crew acceptance.
  const isAmbulance = order.environment !== "sandbox" && (await isAmbulanceOrder(id));
  const mayAssignUnaccepted = !isAmbulance && (order.environment === "sandbox" || (await getMatchingSettings()).autoAssignWithoutAcceptance);

  if (mode === "customer_selects") {
    // The customer picks (see /orders/:id/applicants) — this poll only ever
    // acts as the safety net once the order's max-assignment deadline (set
    // at creation) has passed with nobody chosen yet.
    const deadline = order.matching_deadline_at as string | null;
    if (!deadline || Date.now() < parseDbTimestamp(deadline).getTime()) {
      return c.json({ order });
    }
    // The safety net would hand the order to someone who never applied; without permission it keeps waiting for applicants.
    if (!mayAssignUnaccepted) return c.json({ order });
  }

  if (mode === "nearest_window") {
    const deadline = order.matching_deadline_at as string | null;
    if (deadline && Date.now() < parseDbTimestamp(deadline).getTime()) {
      return c.json({ order }); // still collecting applicants
    }
    // Window's up — assign whoever applied nearest so far.
    const applicants = await db.execute({
      sql: `SELECT oa.rider_id, u.name, oa.distance_km FROM order_applications oa
            JOIN users u ON u.id = oa.rider_id
            WHERE oa.order_id = ? AND oa.status = 'pending' AND oa.rider_id <> ?
            AND NOT EXISTS (SELECT 1 FROM orders busy WHERE busy.rider_id = oa.rider_id
              AND busy.environment = ? AND busy.stage NOT IN ('Settle', 'Cancelled'))
            ORDER BY oa.distance_km ASC LIMIT 1`,
      args: [id, String(order.customer_id), String(order.environment)],
    });
    const best = applicants.rows[0] as Row | undefined;
    if (best) {
      const { serviceRangeKm } = await getDeliverySettings();
      const distanceKm = best.distance_km as number | null;
      const outOfRange = distanceKm != null && distanceKm > serviceRangeKm;
      const bestRiderId = best.rider_id as string;
      const assigned = await assignRider(id, order, bestRiderId, best.name as string, outOfRange);
      if (assigned) return c.json({ order: await getOrder(id) });
    }
    // Nobody's applied yet — extend the window rather than falling back
    // immediately, unless the overall SLA ceiling has now been reached.
    const { maxAssignmentMinutes, nearestWindowSeconds } = await getMatchingSettings();
    const ceilingReached =
      Date.now() - parseDbTimestamp(order.created_at as string).getTime() > maxAssignmentMinutes * 60 * 1000;
    if (!ceilingReached || !mayAssignUnaccepted) {
      await touchOrder(id, { matching_deadline_at: new Date(Date.now() + nearestWindowSeconds * 1000).toISOString() });
      return c.json({ order: await getOrder(id) });
    }
    // Ceiling reached with zero applicants — fall through to the general
    // auto-match fallback below rather than leaving the customer stuck.
  }

  // first_to_claim: riders take the job themselves from their job list (/orders/:id/claim). Without permission to assign
  // an unaccepted rider, the order simply waits for one to do that, and the customer sees no rider until then.
  if (!mayAssignUnaccepted) return c.json({ order });

  // first_to_claim's own auto-poll backstop, and the fallback for
  // nearest_window/customer_selects once their safety net is reached.
  const found = await findAutoMatchCandidate(id, order);
  if (!found) {
    return c.json({ error: "no_riders_available", message: "No verified riders online right now" }, 409);
  }
  await assignRider(id, order, found.riderId, found.riderName, found.outOfRange);
  return c.json({ order: await getOrder(id) });
});

/**
 * A rider actively taking an unmatched "first_to_claim" job from their
 * available-jobs list (see GET /riders/jobs/available) — the primary way
 * those orders get assigned, with the auto-match poll above as a backstop
 * for one nobody's claimed yet. Same staged-radius rule applies here so a
 * rider can't jump the queue by hitting this directly before it's their
 * tier's turn. Orders in another matching mode use /apply instead.
 */
orderRoutes.post("/orders/:id/claim", requireRole("rider"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.customer_id === user.sub) return c.json({ error: "self_transaction", message: "You can't deliver your own order from another Peebee app profile." }, 409);
  if (await isSecondaryBundleOrder(id, order)) return c.json({ error: "bundled_stop", message: "Claim the combined delivery from its first pickup." }, 409);
  if (await isBundleWindowOpen(order)) return c.json({ error: "bundle_window_open", message: "This order is waiting for the customer's pickup choice." }, 409);
  // A retry after a lost response resumes the job this rider already claimed.
  if (order.rider_id === user.sub && !["Settle", "Cancelled"].includes(String(order.stage))) return c.json({ order });
  if (order.rider_id) {
    return c.json({ error: "already_claimed", message: "This job is no longer available or you already have an active job" }, 409);
  }
  if (await isCarOrder(id)) {
    return c.json({ error: "car_order", message: "This is a Peebee Car ride — only car drivers can take it." }, 403);
  }
  const canClaim = order.stage === "Create" || (order.stage === "Match" && !order.rider_id);
  if (!canClaim) {
    return c.json({ error: "invalid_stage", message: `Cannot claim from stage ${order.stage}` }, 409);
  }
  if (order.matching_mode !== "first_to_claim") {
    return c.json({ error: "wrong_mode", message: "This order takes applications instead — use /apply" }, 409);
  }

  const excluded = await db.execute({
    sql: "SELECT 1 FROM order_rider_exclusions WHERE order_id = ? AND rider_id = ?",
    args: [id, user.sub],
  });
  if (excluded.rows.length > 0) {
    return c.json({ error: "not_eligible", message: "You previously declined this order" }, 403);
  }

  const environmentForBalance = order.environment === "sandbox" ? "sandbox" : "live";
  const balanceColumn = environmentForBalance === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  const riderRes = await db.execute({
    sql: `SELECT r.verified, r.is_online, r.stage_lat, r.stage_lng, r.subscription_status, r.subscription_paid_through, r.${balanceColumn} as wallet_balance, u.name
          FROM riders r JOIN users u ON u.id = r.user_id WHERE r.user_id = ?`,
    args: [user.sub],
  });
  const rider = riderRes.rows[0] as Row | undefined;
  if (!rider?.verified) return c.json({ error: "not_verified" }, 403);
  if (!rider.is_online) return c.json({ error: "not_online", message: "Go online to claim jobs" }, 409);
  const monetizationSettings = await getMonetizationSettings();
  if (monetizationSettings.subscriptionEnabled && !isSubscriptionCurrent(rider)) {
    return c.json({ error: "subscription_required", message: "Pay your subscription to start claiming jobs" }, 403);
  }
  const reserveSettings = await getRiderReserveSettings();
  if (!isCashDepositOk(Number(rider.wallet_balance) || 0, monetizationSettings.cashFeeSource, reserveSettings)) {
    return c.json(
      {
        error: "deposit_required",
        message: `Top up your wallet to at least ${formatAmount(reserveSettings.amount)} to keep claiming jobs`,
      },
      403,
    );
  }

  const { serviceRangeKm } = await getDeliverySettings();
  const matchPoint = orderMatchPoint(order);
  const riderLat = rider.stage_lat as number | null;
  const riderLng = rider.stage_lng as number | null;
  const distanceKm =
    matchPoint && riderLat != null && riderLng != null
      ? haversineKm(matchPoint.lat, matchPoint.lng, riderLat, riderLng)
      : null;

  if (beyondRiderRange(distanceKm, await riderRangeKm(user.sub))) {
    return c.json({ error: "out_of_range", message: "This job is outside your range." }, 403);
  }
  if (distanceKm != null) {
    const visibleRadiusKm = await effectiveVisibilityRadiusKm(order);
    if (visibleRadiusKm != null && distanceKm > visibleRadiusKm) {
      return c.json(
        { error: "not_yet_visible", message: "This order isn't open to your area yet — try again shortly" },
        409,
      );
    }
  }
  const outOfRange = distanceKm != null && distanceKm > serviceRangeKm;

  const activeJob = (await db.execute({
    sql: "SELECT id FROM orders WHERE rider_id=? AND environment=? AND stage NOT IN ('Settle','Cancelled') LIMIT 1",
    args: [user.sub, String(order.environment)],
  })).rows[0];
  if (activeJob) return c.json({ error: "rider_busy", message: "Finish or cancel your active job before claiming another one.", activeOrderId: activeJob.id }, 409);

  const assigned = await assignRider(id, order, user.sub, rider.name as string, outOfRange);
  if (!assigned) {
    return c.json({ error: "rider_unavailable", message: "This job is no longer available or you already have an active job" }, 409);
  }

  return c.json({ order: await getOrder(id) });
});

/**
 * A rider offering to take a "nearest_window" or "customer_selects" job —
 * unlike /claim, this doesn't assign the order outright. It just enters the
 * rider into the running: nearest_window auto-picks the closest applicant
 * once its collection window closes (see /orders/:id/match above),
 * customer_selects waits for the customer to pick (see /applicants below).
 */
async function biddingArgs(orderId?: string) {
  const { settings, enabledModes } = await loadBiddingContext();
  // A car ride follows the car matching setting, not the boda rider's list of modes.
  const modes = orderId && (await isCarOrder(orderId)) ? [...new Set<MatchingMode>([...enabledModes, "customer_selects"])] : enabledModes;
  return [settings, modes] as const;
}

const applySchema = z.object({
  /** The applicant's own price for the whole job — only when bidding is on for it. */
  bidAmount: z.number().int().positive().max(10_000_000).optional(),
});

orderRoutes.post("/orders/:id/apply", requireRole("rider"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsedApply = applySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsedApply.success) return c.json({ error: "invalid_body", issues: parsedApply.error.issues }, 400);
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id === user.sub) return c.json({ error: "self_transaction", message: "You can't apply to deliver your own order from another Peebee app profile." }, 409);
  if (await isSecondaryBundleOrder(id, order)) return c.json({ error: "bundled_stop", message: "Apply to the combined delivery from its first pickup." }, 409);
  if (await isBundleWindowOpen(order)) return c.json({ error: "bundle_window_open", message: "This order is waiting for the customer's pickup choice." }, 409);
  if (order.rider_id) {
    return c.json({ error: "already_claimed", message: "This job has already been taken" }, 409);
  }
  if (await isCarOrder(id)) {
    return c.json({ error: "car_order", message: "This is a Peebee Car ride — only car drivers can take it." }, 403);
  }
  const canApply = order.stage === "Create" || (order.stage === "Match" && !order.rider_id);
  if (!canApply) {
    return c.json({ error: "invalid_stage", message: `Cannot apply from stage ${order.stage}` }, 409);
  }
  if (order.matching_mode === "first_to_claim") {
    return c.json({ error: "wrong_mode", message: "This order is first-come-first-served — use /claim" }, 409);
  }

  const excluded = await db.execute({
    sql: "SELECT 1 FROM order_rider_exclusions WHERE order_id = ? AND rider_id = ?",
    args: [id, user.sub],
  });
  if (excluded.rows.length > 0) {
    return c.json({ error: "not_eligible", message: "You previously declined this order" }, 403);
  }

  const applyBalanceColumn = order.environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  const riderRes = await db.execute({
    sql: `SELECT verified, is_online, stage_lat, stage_lng, subscription_status, subscription_paid_through, ${applyBalanceColumn} as wallet_balance
          FROM riders WHERE user_id = ?`,
    args: [user.sub],
  });
  const rider = riderRes.rows[0] as Row | undefined;
  if (!rider?.verified) return c.json({ error: "not_verified" }, 403);
  if (!rider.is_online) return c.json({ error: "not_online", message: "Go online to apply for jobs" }, 409);
  const applyMonetizationSettings = await getMonetizationSettings();
  if (applyMonetizationSettings.subscriptionEnabled && !isSubscriptionCurrent(rider)) {
    return c.json({ error: "subscription_required", message: "Pay your subscription to start applying for jobs" }, 403);
  }
  const applyReserveSettings = await getRiderReserveSettings();
  if (!isCashDepositOk(Number(rider.wallet_balance) || 0, applyMonetizationSettings.cashFeeSource, applyReserveSettings)) {
    return c.json(
      {
        error: "deposit_required",
        message: `Top up your wallet to at least ${formatAmount(applyReserveSettings.amount)} to keep applying for jobs`,
      },
      403,
    );
  }

  const matchPoint = orderMatchPoint(order);
  const riderLat = rider.stage_lat as number | null;
  const riderLng = rider.stage_lng as number | null;
  const distanceKm =
    matchPoint && riderLat != null && riderLng != null
      ? haversineKm(matchPoint.lat, matchPoint.lng, riderLat, riderLng)
      : null;

  if (beyondRiderRange(distanceKm, await riderRangeKm(user.sub))) {
    return c.json({ error: "out_of_range", message: "This job is outside your range." }, 403);
  }
  if (distanceKm != null) {
    const visibleRadiusKm = await effectiveVisibilityRadiusKm(order);
    if (visibleRadiusKm != null && distanceKm > visibleRadiusKm) {
      return c.json(
        { error: "not_yet_visible", message: "This order isn't open to your area yet — try again shortly" },
        409,
      );
    }
  }

  // status goes back to 'pending' on a repeat application, not just the
  // distance. When someone else gets picked every other applicant is marked
  // 'declined', and if that rider later cancels the job returns to the pool —
  // without this reset, anyone who applied the first time round would get an
  // "applied" confirmation while staying invisible to the customer, because
  // the applicant list only shows pending rows.
  // A bid is only taken when bidding is on for this order and it's inside the
  // admin's limits; naming exactly the app's own price is the same as not bidding.
  const bidColumn = await hasColumn("order_applications", "bid_amount");
  let bidAmount: number | null = null;
  if (parsedApply.data.bidAmount != null) {
    if (!bidColumn) return c.json({ error: "bidding_unavailable", message: "Bidding isn't ready yet — apply at the app price." }, 409);
    const bidding = computeBidding(order, ...(await biddingArgs(id)));
    const checked = validateBid(bidding, parsedApply.data.bidAmount);
    if ("error" in checked) return c.json({ error: "bid_not_allowed", message: checked.error }, 400);
    bidAmount = checked.bid === bidding.appPrice ? null : checked.bid;
  }

  const applicationResult = bidColumn
    ? await db.execute({
        sql: `INSERT INTO order_applications (id, order_id, rider_id, distance_km, status, bid_amount)
              SELECT ?, ?, ?, ?, 'pending', ?
              WHERE EXISTS (SELECT 1 FROM orders WHERE id = ? AND rider_id IS NULL AND stage IN ('Create', 'Match'))
                AND NOT EXISTS (SELECT 1 FROM orders WHERE rider_id = ? AND environment = ? AND stage NOT IN ('Settle', 'Cancelled'))
              ON CONFLICT(order_id, rider_id) DO UPDATE SET distance_km = excluded.distance_km, status = 'pending', bid_amount = excluded.bid_amount`,
        args: [newId("app"), id, user.sub, distanceKm, bidAmount, id, user.sub, String(order.environment)],
      })
    : // Before migration 0064 is applied: exactly the previous behaviour.
      await db.execute({
        sql: `INSERT INTO order_applications (id, order_id, rider_id, distance_km, status)
              SELECT ?, ?, ?, ?, 'pending'
              WHERE EXISTS (SELECT 1 FROM orders WHERE id = ? AND rider_id IS NULL AND stage IN ('Create', 'Match'))
                AND NOT EXISTS (SELECT 1 FROM orders WHERE rider_id = ? AND environment = ? AND stage NOT IN ('Settle', 'Cancelled'))
              ON CONFLICT(order_id, rider_id) DO UPDATE SET distance_km = excluded.distance_km, status = 'pending'`,
        args: [newId("app"), id, user.sub, distanceKm, id, user.sub, String(order.environment)],
      });
  if (applicationResult.rowsAffected === 0) {
    return c.json({ error: "rider_unavailable", message: "This job is no longer available or you already have an active job" }, 409);
  }

  return c.json({ ok: true });
});

/** The applicant pool for a "customer_selects" order — enough of each rider's track record to compare. */
orderRoutes.get("/orders/:id/applicants", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    assertCustomer(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }

  const { serviceRangeKm } = await getDeliverySettings();
  const bidding = computeBidding(order, ...(await biddingArgs(id)));
  const applications = await db.execute({
    sql: `SELECT oa.rider_id, u.name, oa.distance_km, ${(await hasColumn("order_applications", "bid_amount")) ? "oa.bid_amount" : "NULL AS bid_amount"} FROM order_applications oa
          JOIN users u ON u.id = oa.rider_id
          WHERE oa.order_id = ? AND oa.status = 'pending'
          AND EXISTS (SELECT 1 FROM orders target WHERE target.id = oa.order_id AND target.rider_id IS NULL AND target.stage IN ('Create', 'Match'))
          AND NOT EXISTS (SELECT 1 FROM orders busy WHERE busy.rider_id = oa.rider_id
            AND busy.environment = ? AND busy.stage NOT IN ('Settle', 'Cancelled'))
          ORDER BY oa.distance_km ASC`,
    args: [id, String(order.environment)],
  });

  const applicantRows = [...(applications.rows as Row[])];
  // With bidding on, the best price comes first (nearest breaks ties).
  if (bidding.active) {
    const priceOf = (r: Row) => (r.bid_amount as number | null) ?? bidding.appPrice ?? 0;
    applicantRows.sort(
      (a, b) => priceOf(a) - priceOf(b) || ((a.distance_km as number | null) ?? Infinity) - ((b.distance_km as number | null) ?? Infinity),
    );
  }

  const applicants = await Promise.all(
    applicantRows.map(async (row) => {
      const riderId = row.rider_id as string;
      const [stats, comments] = await Promise.all([
        db.execute({
          sql: `SELECT AVG(orr.rating) as avg_rating, COUNT(*) as review_count, SUM(orr.recommended) as recommend_count,
                       SUM(CASE WHEN TRIM(COALESCE(orr.comment, '')) != '' THEN 1 ELSE 0 END) as comment_count
                FROM order_ratings orr JOIN orders o ON o.id = orr.order_id WHERE orr.rider_id = ? AND o.environment = ?`,
          args: [riderId, String(order.environment)],
        }),
        db.execute({
          sql: `SELECT orr.comment FROM order_ratings orr JOIN orders o ON o.id = orr.order_id
                WHERE orr.rider_id = ? AND o.environment = ? AND orr.comment IS NOT NULL ORDER BY orr.created_at DESC LIMIT 3`,
          args: [riderId, String(order.environment)],
        }),
      ]);
      const statsRow = stats.rows[0] as Row | undefined;
      const distanceKm = row.distance_km as number | null;
      return {
        riderId,
        riderName: row.name as string,
        distanceKm,
        outOfServiceRange: distanceKm != null && distanceKm > serviceRangeKm,
        // What this applicant asks for the job (their bid, else the app's price),
        // plus the app's own price so the customer can compare. Null when bidding is off.
        price: bidding.active ? ((row.bid_amount as number | null) ?? bidding.appPrice) : null,
        bidAmount: bidding.active ? ((row.bid_amount as number | null) ?? null) : null,
        appPrice: bidding.active ? bidding.appPrice : null,
        avgRating: statsRow?.avg_rating != null ? Math.round((statsRow.avg_rating as number) * 10) / 10 : null,
        reviewCount: Number(statsRow?.review_count ?? 0),
        recommendCount: Number(statsRow?.recommend_count ?? 0),
        commentCount: Number(statsRow?.comment_count ?? 0),
        recentComments: (comments.rows as Row[]).map((r) => r.comment as string),
      };
    }),
  );

  return c.json({ applicants });
});

/** Only the customer for this application can inspect the rider's public profile. */
orderRoutes.get("/orders/:id/applicants/:riderId/profile", async (c) => {
  const order = await getOrder(c.req.param("id"));
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== c.get("user").sub) return c.json({ error: "forbidden" }, 403);
  const riderId = c.req.param("riderId");
  const application = await db.execute({
    sql: "SELECT 1 FROM order_applications WHERE order_id = ? AND rider_id = ?",
    args: [String(order.id), riderId],
  });
  // A rider who applied, or the rider already matched (who may have claimed the ride without applying).
  if (!application.rows.length && order.rider_id !== riderId) return c.json({ error: "not_found" }, 404);
  const offset = Number(c.req.query("offset") ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return c.json({ error: "invalid_offset" }, 400);
  const profile = await getApplicantProfile(riderId, String(order.environment), offset);
  if (!profile) return c.json({ error: "not_found" }, 404);
  return c.json(profile);
});

/** The customer's pick, for a "customer_selects" order — assigns that rider and turns away the rest. */
orderRoutes.post("/orders/:id/applicants/:riderId/select", async (c) => {
  const id = c.req.param("id");
  const riderId = c.req.param("riderId") as string;
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    assertCustomer(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.rider_id) {
    return c.json({ error: "already_claimed", message: "This order already has a rider" }, 409);
  }

  const application = await db.execute({
    sql: `SELECT oa.distance_km, ${(await hasColumn("order_applications", "bid_amount")) ? "oa.bid_amount" : "NULL AS bid_amount"}, u.name FROM order_applications oa JOIN users u ON u.id = oa.rider_id WHERE oa.order_id = ? AND oa.rider_id = ? AND oa.status = 'pending'`,
    args: [id, riderId],
  });
  const row = application.rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found", message: "That rider hasn't applied for this order" }, 404);

  const { serviceRangeKm } = await getDeliverySettings();
  const distanceKm = row.distance_km as number | null;
  const outOfRange = distanceKm != null && distanceKm > serviceRangeKm;

  const assigned = await assignRider(id, order, riderId, row.name as string, outOfRange);
  if (!assigned) {
    return c.json({ error: "rider_unavailable", message: "This rider or job is no longer available. Please choose another rider." }, 409);
  }

  // The customer chose a bid: that bid is now the price. (Bids are only ever
  // applied on the customer's own pick — never by auto-matching.)
  const bid = row.bid_amount as number | null;
  if (bid != null) {
    const bidding = computeBidding(order, ...(await biddingArgs(id)));
    if (bidding.active && bidding.appPrice != null && bid !== Number(order.estimated_total)) {
      const changed = await db.execute({
        sql: `UPDATE orders SET app_price = COALESCE(app_price, estimated_total), estimated_total = ?, delivery_fee = ?,
                time_fee_policy = NULL, updated_at = datetime('now')
              WHERE id = ? AND rider_id = ? AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = ?)`,
        args: [bid, bid, id, riderId, id],
      });
      if (changed.rowsAffected > 0) {
        await snapshotTimeFees(id, bid);
        await logEvent(
          id,
          String(order.payment_rail === "float" ? "Shop" : "Match"),
          `Price agreed at UGX ${bid.toLocaleString("en-UG")} (rider's bid; app price UGX ${bidding.appPrice.toLocaleString("en-UG")})`,
          riderId,
        );
      }
    }
  }

  return c.json({ order: await getOrder(id) });
});

// ---------------------------------------------------------------------------
// Cancel — a rider backing out of a job they were matched to. The order
// drops back into the matching pool instead of being cancelled outright,
// and this rider is never offered it again.
// ---------------------------------------------------------------------------

const CANCELLABLE_STAGES = ["Match", "Fund", "Shop", "Substitute", "Approve", "Deliver", "Arrived"];

orderRoutes.post("/orders/:id/cancel", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (!CANCELLABLE_STAGES.includes(order.stage as string)) {
    return c.json({ error: "invalid_stage", message: `Cannot cancel from stage ${order.stage}` }, 409);
  }
  // RideShare seat bookings belong to a specific scheduled trip/driver and must NEVER be detached into generic on-demand matching.
  const { getCarpoolSeatForOrder, releaseStaleSeats } = await import("../car/carpool.js");
  const carpoolSeat = await getCarpoolSeatForOrder(id);
  if (carpoolSeat) {
    const anyPayment = await db.execute({
      sql: "SELECT 1 FROM payments WHERE order_id = ? AND type = 'collection' AND status IN ('pending', 'unknown', 'successful') LIMIT 1",
      args: [id],
    });
    if (anyPayment.rows.length > 0) {
      return c.json({
        error: "rideshare_paid_cancel_blocked",
        message: "This RideShare passenger has paid or has a payment in progress. Use the RideShare passenger cancellation (which refunds their wallet) or contact support.",
      }, 409);
    }
    await touchOrder(id, { stage: "Cancelled" });
    await db.execute({ sql: "UPDATE lists SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?", args: [String(order.list_id)] });
    await logEvent(id, "Cancelled", "RideShare driver cancelled unpaid seat reservation", user.sub);
    await releaseStaleSeats();
    return c.json({ order: await getOrder(id) });
  }
  if (order.restaurant_id && (["Deliver", "Arrived"].includes(String(order.stage)) || order.food_pickup_rider_confirmed_at)) {
    return c.json({
      error: "custody_pending",
      message: "Food is already in your custody or out for delivery. Contact support or follow the return/exception flow instead of cancelling.",
    }, 409);
  }
  if (await isMoveCustodyActive(id)) {
    return c.json({
      error: "custody_pending",
      message: "Move cargo is already loaded in your custody. Report a vehicle failure or complete an authorized return-to-sender instead of cancelling.",
    }, 409);
  }
  // Goods parcels & relay legs: never strand a parcel in custody or rewind a relayed order to Match/Create.
  if (order.type === "parcel" && !order.is_ride) {
    if (await releaseUncollectedLastMileLeg(id, user.sub)) {
      await db.execute({ sql: "INSERT OR IGNORE INTO order_rider_exclusions (order_id, rider_id) VALUES (?, ?)", args: [id, user.sub] });
      await db.execute({ sql: "DELETE FROM rider_order_locks WHERE rider_id = ? AND order_id = ?", args: [user.sub, id] });
      return c.json({ order: await getOrder(id) });
    }
    if (["Deliver", "Arrived"].includes(String(order.stage)) || order.parcel_pickup_confirmed_at) {
      return c.json({
        error: "custody_pending",
        message: "This parcel is already in your custody or out for delivery. Report a return or custody exception instead of cancelling.",
      }, 409);
    }
  }

  const custodyCheck = !!order.delivery_bundle_id && await hasTable("bundle_pickup_confirmations");
  if (custodyCheck) {
    const held = await db.execute({ sql: `SELECT 1 FROM bundle_pickup_confirmations p JOIN orders o ON o.id=p.order_id
      WHERE o.delivery_bundle_id=? AND o.customer_id=? AND o.environment=? AND p.rider_id=? AND o.stage NOT IN ('Cancelled','Settle') LIMIT 1`,
      args: [String(order.delivery_bundle_id), String(order.customer_id), String(order.environment), user.sub] });
    if ((await db.execute({sql:"SELECT 1 FROM bundle_delivery_issues WHERE bundle_id=? AND status!='resolved'",args:[String(order.delivery_bundle_id)]})).rows.length) return c.json({error:"issue_pending",message:"Resolve the open pickup issue before leaving the job."},409);
    if (held.rows.length) return c.json({ error: "custody_pending", message: "A collected item is still in your custody. Arrange a confirmed handoff before leaving this delivery." }, 409);
  }

  // Money already collected? Skip back to "Match" (needs a new rider only) —
  // rewinding all the way to "Create" would re-expose the funding step and
  // risk a double charge. Otherwise a full "Create" rewind is safe.
  const paid = await db.execute({
    sql: "SELECT id FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful' LIMIT 1",
    args: [id],
  });
  let nextStage = paid.rows.length > 0 ? "Match" : "Create";
  if (order.stage === "Fund" && nextStage === "Create") {
    // Leaving while the customer's payment is still in flight: the order stays at Fund with no rider, so that payment,
    // when it settles, moves the order to Match (paid) or back to Create (failed) exactly as it does for any order
    // with no rider. Rewinding to Create here would strand a payment that completes afterwards.
    const inFlight = await db.execute({
      sql: "SELECT id FROM payments WHERE order_id = ? AND type = 'collection' AND status IN ('pending', 'unknown') LIMIT 1",
      args: [id],
    });
    if (inFlight.rows.length > 0) nextStage = "Fund";
  }

  if (order.stage === "Arrived") await closeWaiting(order, user.sub);

  if (custodyCheck) {
    const released = await db.execute({ sql: `UPDATE orders SET rider_id=NULL,stage=?,matched_out_of_range=0,rider_departed_at=NULL,rider_arrived_at=NULL,waiting_closed_at=NULL,updated_at=datetime('now')
      WHERE id=? AND rider_id=? AND stage=? AND NOT EXISTS (SELECT 1 FROM bundle_delivery_issues bi WHERE bi.bundle_id=orders.delivery_bundle_id AND bi.status!='resolved') AND NOT EXISTS (SELECT 1 FROM bundle_pickup_confirmations p JOIN orders o ON o.id=p.order_id
        WHERE o.delivery_bundle_id=? AND o.customer_id=? AND o.environment=? AND p.rider_id=? AND o.stage NOT IN ('Cancelled','Settle'))`,
      args: [nextStage, id, user.sub, String(order.stage), String(order.delivery_bundle_id), String(order.customer_id), String(order.environment), user.sub] });
    if (!released.rowsAffected) return c.json({ error: "custody_pending", message: "The delivery changed or a collected item is still in your custody. Refresh and arrange a confirmed handoff." }, 409);
  } else {
    await touchOrder(id, { rider_id: null, stage: nextStage, matched_out_of_range: 0, rider_departed_at: null, rider_arrived_at: null, waiting_closed_at: null });
  }
  await db.execute({ sql: "INSERT OR IGNORE INTO order_rider_exclusions (order_id, rider_id) VALUES (?, ?)", args: [id, user.sub] });
  await db.execute({ sql: "DELETE FROM rider_order_locks WHERE rider_id = ? AND order_id = ?", args: [user.sub, id] });
  await logEvent(id, nextStage, "Rider cancelled — order returned to the job pool", user.sub);

  return c.json({ order: await getOrder(id) });
});

// ---------------------------------------------------------------------------
// Customer-initiated cancel/delete — only while nothing has actually
// happened yet: no rider assigned. A relay may already be paid before any
// rider (relayPaysBeforeRider): cancel refunds it to the wallet, and delete
// refuses a paid order so no payment is ever dropped. Once
// a rider's attached, backing out affects someone else's day and goes
// through support instead of a self-service button.
// ---------------------------------------------------------------------------

/** A rider who has been matched to a ride its customer never paid for can close it instead of waiting. After the
 * admin-set wait the order is cancelled (nothing was paid, so nothing is refunded), the rider is freed and the
 * customer is told. A payment that is pending or successful blocks it. */
orderRoutes.post("/orders/:id/close-unpaid", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.stage !== "Match" || order.payment_rail !== "escrow") {
    return c.json({ error: "invalid_stage", message: "This order is already paid or under way." }, 409);
  }
  const paid = await db.execute({
    sql: "SELECT 1 FROM payments WHERE order_id = ? AND type = 'collection' AND status IN ('pending', 'unknown', 'successful') LIMIT 1",
    args: [id],
  });
  if (paid.rows.length > 0) return c.json({ error: "payment_started", message: "The customer has started paying — please wait." }, 409);
  const { riderCloseUnpaidMinutes: minutes } = await getMatchingSettings();
  const matchedAt = Date.parse(`${String(order.updated_at).replace(" ", "T")}${String(order.updated_at).includes("Z") ? "" : "Z"}`);
  if (Number.isFinite(matchedAt) && Date.now() - matchedAt < minutes * 60_000) {
    const left = Math.ceil((minutes * 60_000 - (Date.now() - matchedAt)) / 60_000);
    return c.json({ error: "too_early", message: `Please wait ${left} more minute${left === 1 ? "" : "s"} for the customer to pay.` }, 409);
  }
  const result = await db.execute({
    sql: `UPDATE orders SET stage = 'Cancelled', updated_at = datetime('now')
          WHERE id = ? AND stage = 'Match' AND rider_id = ?
            AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = orders.id AND p.type = 'collection' AND p.status IN ('pending', 'unknown', 'successful'))`,
    args: [id, user.sub],
  });
  if (result.rowsAffected === 0) return c.json({ error: "payment_started", message: "The order changed. Refresh and try again." }, 409);
  await db.execute({ sql: "UPDATE lists SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?", args: [String(order.list_id)] });
  await db.execute({ sql: "DELETE FROM rider_order_locks WHERE order_id = ?", args: [id] }).catch(() => undefined);
  await logEvent(id, "Cancelled", "Closed by the rider — the customer did not pay in time", user.sub);
  notifyUser(String(order.customer_id), {
    title: "Your ride was closed",
    body: "Your rider closed the ride because it wasn't paid in time. You can request a new one.",
    url: "/orders",
    tag: `ride-closed-${id}`,
  });
  return c.json({ order: await getOrder(id) });
});

const CUSTOMER_CANCELLABLE_STAGES = ["Create", "Match"];

function assertCustomerCancellable(order: Row) {
  if (order.rider_id || !CUSTOMER_CANCELLABLE_STAGES.includes(order.stage as string)) {
    throw new HttpError(409, "This order is already being processed — contact support if you need to cancel it");
  }
}

orderRoutes.post("/orders/:id/customer-cancel", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertCustomer(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: "cannot_cancel", message: e.message }, e.status);
    throw e;
  }

  const parsed = z.object({ acceptedFee: z.number().int().nonnegative().default(0) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const result = await cancelCustomerOrder(order, user.sub, parsed.data.acceptedFee, { customerInitiated: true });
  if (result.error) return c.json({ error: "cannot_cancel", message: result.error }, 409);
  if (await hasTable("carpool_seats")) {
    const { releaseStaleSeats } = await import("../car/carpool.js");
    await releaseStaleSeats().catch(() => undefined);
  }

  return c.json({ order: await getOrder(id) });
});

/** Same eligibility as cancel, plus it drops off the customer's own
 * "Lists" view — the row (and its list) stay in the database for support/
 * admin visibility, never hard-deleted. */
orderRoutes.post("/orders/:id/customer-delete", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertCustomer(order, user.sub);
    assertCustomerCancellable(order);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: "cannot_delete", message: e.message }, e.status);
    throw e;
  }
  // A relay can be paid before any rider: a paid order is cancelled (and refunded) instead, never just deleted.
  const anyPayment = await db.execute({ sql: "SELECT 1 FROM payments WHERE order_id = ? AND type = 'collection' AND status IN ('pending', 'unknown', 'successful') LIMIT 1", args: [id] });
  if (anyPayment.rows.length > 0) {
    return c.json({ error: "cannot_delete", message: "This order is paid. Cancel it instead and the payment goes back to your Peebee wallet." }, 409);
  }

  await touchOrder(id, { stage: "Cancelled" });
  await db.execute({
    sql: "UPDATE lists SET status = 'cancelled', customer_hidden = 1, updated_at = datetime('now') WHERE id = ?",
    args: [order.list_id as string],
  });
  await logEvent(id, "Cancelled", "Deleted by customer", user.sub);

  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Fund (escrow via mobile money collection, or float)
// ---------------------------------------------------------------------------

const fundSchema = z
  .object({
    paymentMethod: z.enum(["mobile_money", "card", "wallet", "cash"]).optional(),
    acceptedAmount: z.number().nonnegative().optional(),
    msisdn: z.string().min(6).max(20).optional(),
    // Only sent when the admin has Peebee's own card form switched on (Flutterwave direct card).
    card: cardSchema.optional(),
    useWallet: z.boolean().optional(),
    // Pay from someone else's wallet instead of your own — only valid
    // when that owner has an active wallet_shares grant to this customer.
    walletOwnerId: z.string().optional(),
    // Which of the (possibly shared) owner's wallets to pay from —
    // omitted or "primary" means their original wallet.
    walletId: z.string().optional(),
    // A promo code the customer typed; offers that apply by themselves need nothing here.
    offerCode: z.string().trim().max(30).nullable().optional(),
  })
  .refine((data) => data.paymentMethod === "cash" || data.paymentMethod === "card" || !!data.msisdn || !!data.useWallet, { message: "Provide a mobile money number or pay from wallet" })
  .refine((data) => !data.paymentMethod || data.paymentMethod === "cash" ||
    (data.paymentMethod === "wallet" ? data.useWallet === true : !data.useWallet && (data.paymentMethod === "card" || !!data.msisdn)),
    { message: "The payment details must match the selected method" });

/**
 * Whether this order is paid before any rider exists. A relay can be (see relayPaysBeforeRider); so can an ordinary
 * first-come ride when the admin switch is on. The money is held in escrow, the first rider to take the ride starts it
 * already paid, and an untaken ride is refunded by the job-expiry sweep or when the customer cancels. A ride where the customer
 * picks the rider is paid after the pick, and cars and Taxipress seats keep their own booking flows.
 */
// Parcel relays split payment across handoffs. Timing may change in Admin,
// but direct cash never funds those escrow payouts.
async function parcelRequiresDigitalPayment(order: Row): Promise<boolean> {
  if (order.type !== "parcel" || !(await hasTable("order_relay_legs"))) return false;
  const legs = await db.execute({ sql: "SELECT 1 FROM order_relay_legs WHERE order_id = ? LIMIT 1", args: [String(order.id)] });
  return legs.rows.length > 0;
}

async function orderPaysBeforeRider(order: Row): Promise<boolean> {
  if (await relayPaysBeforeRider(order)) return true;
  if (!order.is_ride || order.rider_id || order.payment_rail !== "escrow" || !["Create", "Match"].includes(String(order.stage))) return false;
  if (!["first_to_claim", "nearest_window"].includes(String(order.matching_mode))) return false;
  if (!(await getMatchingSettings()).ridePayFirstEnabled) return false;
  if (await isCarOrder(String(order.id))) return false;
  if (await taxipressPayRules(String(order.id), String(order.customer_id))) return false;
  return true;
}

orderRoutes.get("/orders/:id/checkout", async (c) => {
  const order = await getOrder(c.req.param("id"));
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.environment !== await getPlatformEnvironment()) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== c.get("user").sub) return c.json({ error: "forbidden" }, 403);
  // A combined delivery is paid once, from its first pickup: the quote is the total for every pickup,
  // from the moment it's ordered (before a rider accepts it too).
  const returnGroup=await returnGroupForOrder(String(order.id));
  if (returnGroup?.group && order.id===returnGroup.p.outbound_order_id && returnGroup.p.return_state==='pending') return c.json(await bundleCheckoutQuote(returnGroup.group));
  const bundleGroup = await unpaidBundleGroup(order);
  // A relay can be paid straight away, before any rider (admin switch): the pay screen shows Pay now.
  const payBeforeRider = (await orderPaysBeforeRider(order)) &&
    (await db.execute({ sql: "SELECT 1 FROM payments WHERE order_id = ? AND type = 'collection' AND status IN ('pending', 'unknown', 'successful') LIMIT 1", args: [String(order.id)] })).rows.length === 0 &&
    (await prepaidBundleGroup(order)) !== "not_ready";
  // Each quote also carries its breakdown (items, subtotal, delivery and its legs) over exactly
  // the orders it charges for, so items + delivery + fees is the amount paid.
  if (bundleGroup && String(bundleGroup.lead.id) === String(order.id)) {
    return c.json({ ...(await bundleCheckoutQuote(bundleGroup)), ...(await checkoutBreakdown(bundleGroup.members)), payBeforeRider });
  }
  const fullAmount = Number(order.final_total ?? order.estimated_total ?? 0);
  // Offers that apply by themselves (and a code passed as ?code=) lower what is charged; the screens already charge these amounts.
  const offer = await resolveOrderOffer(order, c.req.query("code") ?? null);
  const baseAmount = fullAmount - offer.discount;
  const settings = await getMonetizationSettings();
  const input = { baseAmount, deliveryFee: Number(order.delivery_fee ?? 0), orderType: order.type as "parcel" | "shopping" };
  return c.json({
    baseAmount,
    fullAmount,
    offer: offer.enabled && (offer.discount > 0 || offer.cashback > 0)
      ? { discount: offer.discount, cashback: offer.cashback, applied: offer.applied.map((a) => ({ offerId: a.offerId, name: a.name, discount: a.discount, cashback: a.cashback })) }
      : null,
    mobileMoney: baseAmount + computeCheckoutFees(settings, { ...input, payingWithWallet: false }).totalSurcharge,
    wallet: baseAmount + computeCheckoutFees(settings, { ...input, payingWithWallet: true }).totalSurcharge,
    cash: baseAmount,
    ...(await checkoutBreakdown([order], { baseAmountOverride: baseAmount })),
    payBeforeRider,
    ...(await parcelRequiresDigitalPayment(order) ? { parcelDigitalOnly: true } : {}),
    // TaxiPress: whether cash is allowed (switch and per-passenger limit) and the ticket to return to.
    taxipress: await taxipressPayRules(String(order.id), String(order.customer_id)),
  });
});

/** The order page's money breakdown: every live order of a combined delivery (at any stage), or the order alone. */
orderRoutes.get("/orders/:id/breakdown", async (c) => {
  const order = await getOrder(c.req.param("id"));
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.customer_id !== c.get("user").sub) return c.json({ error: "forbidden" }, 403);
  const orders = (await hasColumn("orders", "delivery_bundle_id")) ? await deliveryOrders(order) : [order];
  const breakdown = await checkoutBreakdown(orders);
  return c.json({ ...breakdown, total: breakdown.itemsSubtotal + breakdown.delivery.total });
});

orderRoutes.post("/orders/:id/fund", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  let order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertCustomer(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  // Ride Share: revalidate seat hold expiry, driver/vehicle/permit/route eligibility, and immutable accepted terms before accepting payment.
  if (await hasTable("carpool_seats")) {
    const hasTermsSnap = await hasColumn("carpool_seats", "terms_snapshot_json");
    const seatRow = (await db.execute({
      sql: `SELECT id, status, trip_id, amount${hasTermsSnap ? ", terms_snapshot_json" : ""} FROM carpool_seats WHERE order_id = ? LIMIT 1`,
      args: [id],
    })).rows[0] as Row | undefined;
    if (seatRow) {
      const { eligibleTripSql, releaseStaleSeats, routeLiveSql } = await import("../car/carpool.js");
      await releaseStaleSeats();
      const [eligibleSql, liveRouteClause] = await Promise.all([eligibleTripSql("t"), routeLiveSql("t")]);
      const freshSeat = (await db.execute({
        sql: `SELECT cs.status, t.status AS trip_status, t.depart_at,
                     CASE WHEN ${eligibleSql} AND ${liveRouteClause} THEN 1 ELSE 0 END AS eligible
              FROM carpool_seats cs JOIN carpool_trips t ON t.id = cs.trip_id WHERE cs.id = ?`,
        args: [String(seatRow.id)],
      })).rows[0] as Row | undefined;
      order = (await getOrder(id)) ?? order;
      if (!freshSeat || freshSeat.status !== "booked" || order.stage === "Cancelled" || freshSeat.trip_status === "cancelled" || freshSeat.trip_status === "completed") {
        return c.json({ error: "hold_expired", message: "Your seat hold expired or the trip is no longer available. Search again to book a seat." }, 409);
      }
      if (Number(freshSeat.eligible) !== 1) {
        return c.json({ error: "trip_not_eligible", message: "This trip's driver, vehicle, or route is no longer active. Search again for another trip." }, 409);
      }
      // RS2-04 / RS2R-04: Never charge an unconfirmed, drifted, or corrupted fare relative to the immutable accepted seat terms snapshot.
      let expectedSeatTotal = Number(seatRow.amount);
      if (hasTermsSnap && seatRow.terms_snapshot_json) {
        let snapTotal: number | null = null;
        try {
          const snap = JSON.parse(String(seatRow.terms_snapshot_json)) as { total?: unknown };
          const n = Number(snap?.total);
          if (Number.isFinite(n) && n > 0) snapTotal = n;
        } catch {
          snapTotal = null;
        }
        if (snapTotal == null) {
          return c.json({ error: "invalid_terms_snapshot", message: "The saved seat terms are invalid. Cancel this hold and re-confirm before paying." }, 409);
        }
        expectedSeatTotal = snapTotal;
      }
      const currentOrderTotal = Number((order.final_total as number | null) ?? (order.estimated_total as number | null) ?? 0);
      if (currentOrderTotal !== expectedSeatTotal) {
        return c.json({ error: "terms_mismatch", message: "The seat fare no longer matches your accepted booking terms. Cancel this hold and re-confirm before paying." }, 409);
      }
    }
  }
  if (order.restaurant_id) {
    if (!(await isServiceEnabled("food"))) return servicePaused(c, "food");
    const restRes = await db.execute({
      sql: "SELECT status, environment FROM restaurants WHERE id = ?",
      args: [String(order.restaurant_id)],
    });
    const rest = restRes.rows[0] as Row | undefined;
    if (!rest || rest.status !== "active" || rest.environment !== order.environment) {
      return c.json({
        error: "restaurant_unavailable",
        message: "This restaurant is no longer accepting new payments or orders.",
      }, 409);
    }
  }
  // A relay order may be paid as soon as it is placed (admin switch), before any rider:
  const returnBody=await c.req.raw.clone().json().catch(()=>({}));
  const returnParsed=fundSchema.safeParse(returnBody);
  const returnFunding=returnParsed.success ? await fundReturnOrder(c,order,returnParsed.data,{getOrder,touchOrder,logEvent,paymentReturnUrl}) : null;
  if (returnFunding) return returnFunding;
  // it is held in escrow and goes straight to Shop once the first-leg rider is assigned.
  const payFirst = await orderPaysBeforeRider(order);
  if (order.stage !== "Match" && !payFirst) {
    return c.json({ error: "invalid_stage", message: `Cannot fund from stage ${order.stage}` }, 409);
  }

  // final_total is set the moment a fee proposal or item substitution is
  // approved — charge that when present so an accepted pre-funding fee
  // change is actually what gets collected, not the original estimate.
  const baseAmount = (order.final_total as number | null) ?? (order.estimated_total as number | null) ?? 0;

  const body = await c.req.json().catch(() => ({}));
  const parsed = fundSchema.safeParse(order.payment_rail === "float" && !body?.paymentMethod ? { ...body, paymentMethod: "cash" } : body);
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (!order.rider_id && !payFirst) return c.json({ error: "invalid_stage", message: "Please select a rider before confirming payment." }, 409);
  // A guest token proves nothing about who owns the account behind it, so it can never spend a wallet.
  if (user.guestOrderId && (parsed.data.useWallet || parsed.data.paymentMethod === "wallet" || parsed.data.walletOwnerId)) {
    return c.json({ error: "guest_scope", message: "Pay with mobile money or card, or sign in to use your wallet." }, 403);
  }
  if (parsed.data.paymentMethod === "cash" && await parcelRequiresDigitalPayment(order)) {
    return c.json({ error: "relay_requires_prepay", message: "Relay deliveries are paid in the app, not in cash." }, 409);
  }
  if (payFirst && parsed.data.paymentMethod === "cash") {
    return c.json(order.is_ride
      ? { error: "ride_requires_prepay", message: "Pay in the app now. If you'd rather pay cash, choose a rider first." }
      : { error: "relay_requires_prepay", message: "Relay deliveries are paid in the app, not in cash." }, 409);
  }
  if (parsed.data.paymentMethod === "cash" && await isCarOrder(id)) {
    return c.json({ error: "car_requires_prepay", message: "Car and Ride Share trips are paid in the app, not in cash." }, 409);
  }
  // TaxiPress: the cash switch and the per-passenger cash-booking limit apply here too.
  const taxipress = await taxipressPayRules(id, String(order.customer_id));
  if (taxipress && parsed.data.paymentMethod === "cash" && !taxipress.cashAllowed) {
    return c.json({ error: "taxipress_cash_not_allowed", message: taxipress.cashReason }, 409);
  }

  // Combined delivery (two pickups, one rider): one payment from the first pickup covers every pickup.
  const bundleGroup = payFirst ? await prepaidBundleGroup(order) : await unfundedBundleGroup(order);
  if (bundleGroup === "not_ready") return c.json({ error: "invalid_stage", message: "This order has changed. Refresh before paying." }, 409);
  if (bundleGroup) {
    if (String(bundleGroup.lead.id) !== id) {
      return c.json({ error: "bundled_stop", message: "This pickup is paid together with the first one. Pay for the combined delivery from there.", payWithOrderId: String(bundleGroup.lead.id) }, 409);
    }
    return fundBundle({
      c,
      user,
      group: bundleGroup,
      body: parsed.data,
      payFirst,
      deps: { getOrder, touchOrder, logEvent, paymentReturnUrl },
    });
  }

  if (parsed.data.paymentMethod === "cash") {
    // Float rail: the customer hands the rider the full cash amount —
    // items, delivery fee, and the platform's own cut all together, same
    // as if nothing about monetization existed. The platform's share of
    // that cash is a debt the rider now owes Peebee, not something collected
    // here — see POST /orders/:id/settle, which computes it and notifies
    // the rider once the order actually completes (the fee only makes
    // sense once the final total is locked in).
    const cashOffer = await resolveOrderOffer(order, parsed.data.offerCode ?? null);
    if (parsed.data.acceptedAmount != null && parsed.data.acceptedAmount !== baseAmount - cashOffer.discount) {
      return c.json({ error: "amount_changed", message: "The total has changed. Review the updated amount before continuing." }, 409);
    }
    const confirmed = await db.execute({
      sql: "UPDATE orders SET payment_rail = 'float', stage = 'Shop', updated_at = datetime('now') WHERE id = ? AND stage = 'Match' AND rider_id = ? AND COALESCE(final_total, estimated_total, 0) = ? AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = ? AND status IN ('pending', 'unknown', 'successful'))",
      args: [id, String(order.rider_id), baseAmount, id],
    });
    if (!confirmed.rowsAffected) return c.json({ error: "invalid_stage", message: "This order has changed. Refresh before continuing." }, 409);
    await reserveOffers(order, cashOffer);
    await logEvent(id, "Fund", "Cash rail — rider collects full payment from the customer on delivery", user.sub);
    return c.json({ order: await getOrder(id), funded: true, rail: "float" });
  }

  // Fee breakdown is computed once, here, and persisted — Settle reads it
  // back rather than recomputing against whatever the admin-configured
  // rates happen to be by the time the order settles. See
  // ../lib/monetization.ts.
  const monetizationSettings = await getMonetizationSettings();
  // Offers: what the customer pays is the fare less the discount; the rider is made whole later, at settlement.
  const offer = await resolveOrderOffer(order, parsed.data.offerCode ?? null);
  const payableBase = baseAmount - offer.discount;
  const fees = computeCheckoutFees(monetizationSettings, {
    baseAmount: payableBase,
    deliveryFee: (order.delivery_fee as number | null) ?? 0,
    orderType: order.type as "parcel" | "shopping",
    payingWithWallet: !!parsed.data.useWallet,
  });
  const amount = payableBase + fees.totalSurcharge;
  if (parsed.data.acceptedAmount != null && parsed.data.acceptedAmount !== amount) {
    return c.json({ error: "amount_changed", message: "The total has changed. Review the updated amount before paying." }, 409);
  }
  // Who may hold the order while it is being paid: its matched rider, or (a relay paid
  // first) nobody yet. A paid relay with no rider waits in Match; otherwise shopping starts.
  const holdWhere = payFirst ? "stage IN ('Create', 'Match') AND rider_id IS NULL" : "stage = 'Match' AND rider_id = ?";
  const holdArgs = payFirst ? [] : [String(order.rider_id)];
  const startStage = String(order.stage);
  const hasFees = fees.serviceFee > 0 || fees.processingFeeCustomer > 0 || fees.processingFeeRider > 0 || fees.deliveryCommission > 0;
  if (hasFees) {
    await db.execute({
      sql: `INSERT INTO order_fees (order_id, service_fee, processing_fee_customer, processing_fee_rider, delivery_commission)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(order_id) DO UPDATE SET
              service_fee = excluded.service_fee, processing_fee_customer = excluded.processing_fee_customer,
              processing_fee_rider = excluded.processing_fee_rider, delivery_commission = excluded.delivery_commission`,
      args: [id, fees.serviceFee, fees.processingFeeCustomer, fees.processingFeeRider, fees.deliveryCommission],
    });
  } else {
    await db.execute({ sql: "DELETE FROM order_fees WHERE order_id = ?", args: [id] });
  }

  if (parsed.data.useWallet) {
    const walletId = !parsed.data.walletId || parsed.data.walletId === "primary" ? undefined : parsed.data.walletId;
    let walletOwnerId = user.sub;
    if (parsed.data.walletOwnerId && parsed.data.walletOwnerId !== user.sub) {
      const share = await db.execute({
        sql: `SELECT 1 FROM wallet_shares WHERE owner_id = ? AND grantee_id = ? AND status = 'active'
              AND wallet_id ${walletId ? "= ?" : "IS NULL"}`,
        args: walletId ? [parsed.data.walletOwnerId, user.sub, walletId] : [parsed.data.walletOwnerId, user.sub],
      });
      if (share.rows.length === 0) return c.json({ error: "wallet_not_shared" }, 403);
      walletOwnerId = parsed.data.walletOwnerId;
    } else if (walletId) {
      // Paying from one of your own secondary wallets — ownership check.
      const owned = await db.execute({ sql: "SELECT 1 FROM wallets WHERE id = ? AND owner_id = ?", args: [walletId, user.sub] });
      if (owned.rows.length === 0) return c.json({ error: "not_found", message: "That wallet doesn't exist" }, 404);
    }
    const sharedSpend = walletOwnerId !== user.sub;
    if (await walletIsFrozen(walletOwnerId, walletId)) {
      return c.json({ error: "account_frozen", message: "This account is frozen. Unfreeze it to pay. Money can still come in." }, 409);
    }

    // Reserve funding before debiting; cancellation and duplicate funding
    // requests cannot race a wallet payment.
    const funding = await db.execute({ sql: `UPDATE orders SET payment_rail = 'escrow', stage = 'Fund', updated_at = datetime('now') WHERE id = ? AND ${holdWhere} AND COALESCE(final_total, estimated_total, 0) = ? AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = ? AND status IN ('pending', 'unknown', 'successful'))`, args: [id, ...holdArgs, baseAmount, id] });
    if (!funding.rowsAffected) return c.json({ error: "invalid_stage", message: "This order has changed. Refresh before paying." }, 409);

    await reserveOffers(order, offer);
    // Wallet credit (bonuses, cashback) pays too where the admin allows it for this kind of order.
    const creditModule: CreditModule = taxipress ? "taxipress" : offer.vehicle === "car" ? "ride_car" : offer.vehicle === "boda" ? "ride_boda" : "delivery";
    const paymentId = await payFromWalletWithCredit({
      userId: walletOwnerId,
      amount,
      orderId: id,
      note: `Order ${id}`,
      actorId: sharedSpend ? user.sub : undefined,
      environment: order.environment as "live" | "sandbox",
      walletId,
      creditModule,
    });
    if (!paymentId) {
      await db.execute({ sql: "UPDATE orders SET stage = ? WHERE id = ? AND stage = 'Fund'", args: [startStage, id] });
      await releaseOffers(id);
      return c.json({ error: "insufficient_wallet_balance" }, 409);
    }

    if (payFirst) {
      // Held in escrow; merchant allocations start once the first-leg rider is assigned.
      await touchOrder(id, { stage: "Match" });
      await logEvent(id, "Fund", sharedSpend ? "Paid from a shared wallet — held until a rider is assigned" : "Paid from wallet — held until a rider is assigned", user.sub);
      return c.json({ order: await getOrder(id), payment: { id: paymentId, status: "successful", network: null } });
    }
    await touchOrder(id, { stage: "Shop" });
    await activateMerchantAllocationsForFundedOrder(id);
    const started = order.is_ride ? "ride started" : "shopping started";
    await logEvent(id, "Fund", sharedSpend ? `Paid from a shared wallet — ${started}` : `Paid from wallet — ${started}`, user.sub);
    return c.json({ order: await getOrder(id), payment: { id: paymentId, status: "successful", network: null } });
  }

  const paymentId = newId("pay");
  const fundingToken = newId("fund");
  const funding = await executeBatch([
    { sql: `UPDATE orders SET payment_rail = 'escrow', stage = 'Fund', time_action_token = ?, updated_at = datetime('now') WHERE id = ? AND ${holdWhere} AND COALESCE(final_total, estimated_total, 0) = ? AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = ? AND status IN ('pending', 'unknown', 'successful'))`, args: [fundingToken, id, ...holdArgs, baseAmount, id] },
    {
      sql: `INSERT INTO payments (id, order_id, type, provider, provider_ref, msisdn, amount, currency, status)
            SELECT ?, id, 'collection', 'unassigned', NULL, ?, ?, 'UGX', 'pending' FROM orders WHERE id = ? AND time_action_token = ?`,
      args: [paymentId, parsed.data.msisdn ?? null, amount, id, fundingToken],
    },
  ]);
  if (!funding[0]) return c.json({ error: "invalid_stage", message: "This order has changed. Refresh before paying." }, 409);
  await reserveOffers(order, offer);
  let providerRef: string;
  let network: MobileMoneyNetwork | null;
  let provider: string;
  let redirectUrl: string | undefined;
  let nextAction: PaymentNextAction | undefined;
  try {
    const initiated = await initiateCollection({
      referenceId: paymentId,
      msisdn: parsed.data.paymentMethod === "card" ? undefined : parsed.data.msisdn,
      method: parsed.data.paymentMethod === "card" || parsed.data.paymentMethod === "mobile_money" ? parsed.data.paymentMethod : undefined,
      card: parsed.data.card,
      amount,
      name: user.name,
      returnUrl: (await isGuestOrder(id)) ? guestReturnUrl(id) : taxipress ? taxipressReturnUrl(taxipress.bookingId, id) : paymentReturnUrl(id),
      forceMock: order.environment === "sandbox",
    });
    providerRef = initiated.providerRef;
    network = initiated.network;
    provider = initiated.provider;
    redirectUrl = initiated.redirectUrl;
    nextAction = initiated.nextAction;
  } catch (err) {
    await executeBatch([
      { sql: "UPDATE payments SET status = 'failed', updated_at = datetime('now') WHERE id = ?", args: [paymentId] },
      { sql: "UPDATE orders SET stage = ?, updated_at = datetime('now') WHERE id = ? AND stage = 'Fund'", args: [startStage, id] },
    ]);
    await releaseOffers(id);
    if (err instanceof UnsupportedNetworkError) {
      return c.json({ error: "unsupported_network", message: err.message }, 400);
    }
    console.error("Escrow collection request failed:", err);
    return c.json(
      paymentProviderErrorResponse(err, "Couldn't reach mobile money just now. Please try again."),
      paymentProviderHttpStatus(err),
    );
  }

  try {
    await executeBatch([
      {
        sql: "UPDATE payments SET provider = ?, provider_ref = ?, network = ?, updated_at = datetime('now') WHERE id = ?",
        args: [provider, providerRef, network, paymentId],
      },
      {
        sql: `INSERT INTO provider_operations
              (id, operation_type, business_type, business_id, provider, provider_ref,
               idempotency_key, amount, environment, status, next_check_at)
              VALUES (?, 'collection', 'payment', ?, ?, ?, ?, ?, ?, 'submitted', datetime('now', '+2 minutes'))`,
        args: [newId("pop"), paymentId, provider, providerRef, `payment:${paymentId}:collection`, amount, order.environment],
      },
    ]);
  } catch (error) {
    // The provider already accepted this collection. Preserve the reference
    // and reconciliation job with best-effort idempotent writes; never put
    // the order back at Match, which would invite a duplicate charge.
    console.error("Collection accepted by provider but atomic persistence failed", paymentId, providerRef, error);
    const paymentSaved = await db.execute({
      sql: "UPDATE payments SET provider = ?, provider_ref = ?, network = ?, updated_at = datetime('now') WHERE id = ?",
      args: [provider, providerRef, network, paymentId],
    }).then(() => true).catch(() => false);
    const operationSaved = await db.execute({
      sql: `INSERT OR IGNORE INTO provider_operations
            (id, operation_type, business_type, business_id, provider, provider_ref,
             idempotency_key, amount, environment, status, next_check_at)
            VALUES (?, 'collection', 'payment', ?, ?, ?, ?, ?, ?, 'unknown', datetime('now', '+2 minutes'))`,
      args: [newId("pop"), paymentId, provider, providerRef, `payment:${paymentId}:collection`, amount, String(order.environment)],
    }).then(() => true).catch(() => false);
    if (!paymentSaved || !operationSaved) {
      return c.json({
        error: "collection_status_uncertain",
        message: "The payment request was submitted and may still complete. Do not retry it; support can reconcile this order.",
      }, 502);
    }
  }
  await db.execute({
    sql: "INSERT OR IGNORE INTO order_events (id,order_id,stage,note,actor_id) VALUES (?,?,'Fund',?,?)",
    args: [paymentMethodEventId(paymentId), id, parsed.data.paymentMethod === "card" ? "card" : "mobile_money", user.sub],
  });
  await logEvent(
    id,
    "Fund",
    network ? `${mobileMoneyNetworkLabel(network)} collection requested` : "Collection requested",
    user.sub,
  );

  return c.json({
    order: await getOrder(id),
    payment: { id: paymentId, status: "pending", network },
    redirectUrl,
    nextAction,
  });
});

// ---------------------------------------------------------------------------
// Shop / Substitute / Approve
// ---------------------------------------------------------------------------

const substituteSchema = z.object({
  itemId: z.string().optional(),
  originalName: z.string().min(1).max(120),
  substituteName: z.string().min(1).max(120),
  priceDelta: z.number().int().default(0),
});

orderRoutes.post("/orders/:id/substitutions", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.stage !== "Shop" && order.stage !== "Substitute") {
    return c.json({ error: "invalid_stage", message: `Cannot propose substitution from stage ${order.stage}` }, 409);
  }

  const parsed = substituteSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  let subId: string;
  try { [subId] = await proposeShoppingSubstitutions(order, [parsed.data], user.sub); }
  catch (error) {
    if (error instanceof ShoppingConflict) return c.json({ error: "order_changed", message: error.message }, 409);
    throw error;
  }
  await logEvent(id, "Substitute", `Proposed: ${parsed.data.originalName} → ${parsed.data.substituteName}`, user.sub);

  return c.json({ substitution: subId }, 201);
});

const batchSubstituteSchema = z.object({
  changes: z
    .array(
      z.object({
        itemId: z.string().optional(),
        originalName: z.string().min(1).max(120),
        substituteName: z.string().min(1).max(120),
        priceDelta: z.number().int().default(0),
      }),
    )
    .min(1)
    .max(50),
});

/** Same as POST /substitutions, but for several items at once — one review for the customer instead of many. */
orderRoutes.post("/orders/:id/substitutions/batch", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.stage !== "Shop" && order.stage !== "Substitute") {
    return c.json({ error: "invalid_stage", message: `Cannot propose changes from stage ${order.stage}` }, 409);
  }

  const parsed = batchSubstituteSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const batchId = newId("batch");
  try { await proposeShoppingSubstitutions(order, parsed.data.changes, user.sub, batchId); }
  catch (error) {
    if (error instanceof ShoppingConflict) return c.json({ error: "order_changed", message: error.message }, 409);
    throw error;
  }
  const netDelta = parsed.data.changes.reduce((sum, ch) => sum + ch.priceDelta, 0);
  await logEvent(
    id,
    "Substitute",
    `Proposed ${parsed.data.changes.length} change(s) for approval (${netDelta >= 0 ? "+" : ""}${netDelta})`,
    user.sub,
  );

  return c.json({ batchId, order: await getOrder(id) }, 201);
});

const decisionSchema = z.object({ approve: z.boolean() });

async function substitutionDecision(c: Context, batch: boolean) {
  const id = c.req.param("id")!;
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  const user = c.get("user");
  if (order.customer_id !== user.sub) return c.json({ error: "forbidden" }, 403);
  if (!["Shop", "Substitute", "Approve"].includes(String(order.stage))) return c.json({ error: "invalid_stage", message: "This order no longer accepts substitution decisions." }, 409);
  const parsed = decisionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const selected = await db.execute({
    sql: `SELECT id FROM substitutions WHERE order_id=? AND ${batch ? "batch_id" : "id"}=? AND status='pending'`,
    args: [id, c.req.param(batch ? "batchId" : "subId")!],
  });
  if (!selected.rows.length) return c.json({ error: "decision_already_made", message: "This change is no longer awaiting a decision." }, 409);
  try {
    if (!await decideShoppingSubstitutions(order, selected.rows.map(row => String(row.id)), parsed.data.approve, user.sub)) return c.json({ error: "order_changed", message: "The order changed. Refresh before continuing." }, 409);
  } catch (error) {
    if (error instanceof ShoppingConflict) return c.json({ error: "shopping_budget", message: error.message }, 409);
    throw error;
  }
  return c.json({ order: await getOrder(id) });
}
orderRoutes.post("/orders/:id/substitutions/batch/:batchId/decision", c => substitutionDecision(c, true));
orderRoutes.post("/orders/:id/substitutions/:subId/decision", c => substitutionDecision(c, false));

// ---------------------------------------------------------------------------
// Fee proposals — rider suggests a different total than the auto-calculated
// (or customer-entered) one; customer accepts or rejects it.
// ---------------------------------------------------------------------------

const proposeFeeSchema = z.object({
  proposedTotal: z.number().int().nonnegative(),
  reason: z.string().max(240).optional(),
});

orderRoutes.post("/orders/:id/fee-proposals", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.is_ride && await isVipContract(id, String(order.environment))) return c.json({ error: "vip_adjustment_required" }, 409);
  if (["Create", "Settle", "Cancelled"].includes(String(order.stage))) {
    return c.json({ error: "invalid_stage", message: `Cannot propose a fee from stage ${order.stage}` }, 409);
  }

  const parsed = proposeFeeSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  if (isConcierge(order)) {
    const invalid = await validateShoppingTotal(order, parsed.data.proposedTotal);
    if (invalid) return c.json({ error: "shopping_budget", message: invalid }, 409);
  }
  const previousTotal = (order.final_total as number | null) ?? (order.estimated_total as number | null) ?? 0;
  const proposedTotal = order.type === "parcel" ? roundFare(parsed.data.proposedTotal) : parsed.data.proposedTotal;
  const proposalId = newId("fee");
  const proposed = await db.execute({
    sql: `INSERT INTO fee_proposals (id, order_id, previous_total, proposed_total, reason)
          SELECT ?,id,?,?,? FROM orders WHERE id=? AND rider_id=? AND stage=? AND COALESCE(final_total,estimated_total,0)=?`,
    args: [proposalId, previousTotal, proposedTotal, parsed.data.reason ?? null, id, user.sub, String(order.stage), previousTotal],
  });
  if (!proposed.rowsAffected) return c.json({ error: "order_changed", message: "The order changed. Refresh before proposing a new price." }, 409);
  await logEvent(
    id,
    order.stage as string,
    `Rider suggested a new total: ${formatAmount(proposedTotal)} (was ${formatAmount(previousTotal)})`,
    user.sub,
  );

  return c.json({ proposalId, order: await getOrder(id) }, 201);
});

orderRoutes.post("/orders/:id/fee-proposals/:proposalId/decision", async (c) => {
  const id = c.req.param("id");
  const proposalId = c.req.param("proposalId");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) return c.json({ error: "not_found" }, 404);
  try {
    assertCustomer(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }

  const parsed = decisionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const propRes = await db.execute({
    sql: "SELECT * FROM fee_proposals WHERE id = ? AND order_id = ? AND status = 'pending'",
    args: [proposalId, id],
  });
  const proposal = propRes.rows[0] as Row | undefined;
  if (!proposal) return c.json({ error: "not_found" }, 404);
  if (proposal.kind === "counter") return decideFareCounter(c, id, order, proposal, parsed.data.approve, user.sub);

  if (["Cancelled", "Settle", "Fund"].includes(String(order.stage))) return c.json({ error: "invalid_stage" }, 409);
  const status = parsed.data.approve ? "approved" : "rejected";
  if (parsed.data.approve && isConcierge(order)) {
    const invalid = await validateShoppingTotal(order, Number(proposal.proposed_total));
    if (invalid) return c.json({ error: "shopping_budget", message: invalid }, 409);
  }
  try {
    await executeBatch([
      { sql: `UPDATE orders SET final_total=?, delivery_fee=?, updated_at=datetime('now') WHERE id=? AND stage=? AND COALESCE(final_total,estimated_total,0)=? AND EXISTS(SELECT 1 FROM fee_proposals WHERE id=? AND order_id=? AND status='pending')`,
        args: [parsed.data.approve ? proposal.proposed_total : orderTotal(order), parsed.data.approve && order.type === "parcel" ? proposal.proposed_total : order.delivery_fee ?? null, id, String(order.stage), orderTotal(order), proposalId, id] }, requireChangedRow,
      { sql: "UPDATE fee_proposals SET status=?,updated_at=datetime('now') WHERE id=? AND status='pending'", args: [status, proposalId] }, requireChangedRow,
    ]);
  } catch (error) {
    const fresh = await getOrder(id);
    const prop = (await db.execute({ sql: "SELECT status FROM fee_proposals WHERE id=?", args: [proposalId] })).rows[0];
    if (fresh?.stage !== order.stage || orderTotal(fresh ?? {}) !== orderTotal(order) || prop?.status !== "pending") return c.json({ error: "order_changed", message: "The order changed. Refresh before continuing." }, 409);
    throw error;
  }
  await logEvent(
    id,
    order.stage as string,
    `Fee suggestion ${status}${parsed.data.approve ? ` — new total ${formatAmount(proposal.proposed_total as number)}` : ""}`,
    user.sub,
  );

  return c.json({ order: await getOrder(id) });
});

// ---------------------------------------------------------------------------
// Name your fare + multi-stop rides (migration 0104)
// ---------------------------------------------------------------------------

const OFFER_RATE_LIMIT = { count: 12, windowSeconds: 10 * 60 };
const COUNTER_RATE_LIMIT = { count: 30, windowSeconds: 10 * 60 };

/** The new ride options need migration 0104; until it is applied they answer this instead of failing. */
function featureUnavailable(c: Context) {
  return c.json({ error: "feature_unavailable", code: "feature_unavailable", message: "This option isn't available yet. Book at the standard fare instead." }, 503);
}

function idempotencyKey(c: Context): string | undefined {
  const key = c.req.header("Idempotency-Key")?.trim();
  return key ? key.slice(0, 120) : undefined;
}

async function respondOnce(c: Context, userId: string, orderId: string, status: 200 | 201, body: Record<string, unknown>) {
  await rememberIdempotent(userId, idempotencyKey(c), orderId, status, body);
  return c.json(body, status);
}

/** The app's quote for a boda ride, through any stops, with the Name-your-fare band. */
orderRoutes.get("/rides/quote", async (c) => {
  const num = (key: string) => {
    const raw = c.req.query(key);
    const n = raw == null || raw === "" ? NaN : Number(raw);
    return Number.isFinite(n) ? n : null;
  };
  const pickupLat = num("pickupLat"), pickupLng = num("pickupLng"), destinationLat = num("destinationLat"), destinationLng = num("destinationLng");
  if (pickupLat == null || pickupLng == null || destinationLat == null || destinationLng == null) {
    return c.json({ error: "invalid_query", message: "pickupLat, pickupLng, destinationLat and destinationLng are required" }, 400);
  }
  // stops=lat,lng;lat,lng
  const stopsRaw = (c.req.query("stops") ?? "").trim();
  const stops = stopsRaw
    ? stopsRaw.split(";").slice(0, MAX_STOPS_HARD + 1).map((pair) => {
        const [lat, lng] = pair.split(",").map(Number);
        return { lat, lng };
      })
    : [];
  if (stops.some((p) => !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180)) {
    return c.json({ error: "invalid_query", message: "stops must be lat,lng pairs separated by ;" }, 400);
  }
  const [settings, delivery, available] = await Promise.all([getRideExtrasSettings(), getDeliverySettings(), rideExtrasAvailable()]);
  const maxStops = available.stops ? Math.min(settings.maxStops, MAX_STOPS_HARD) : 0;
  const pickup = { lat: pickupLat, lng: pickupLng }, destination = { lat: destinationLat, lng: destinationLng };
  const stopError = validateStops(stops, maxStops, pickup, destination);
  if (stopError) return c.json({ error: "invalid_stops", message: stopError, maxStops }, 400);
  const rates = { ratePerKm: delivery.rideRatePerKm, minimumFare: delivery.rideMinimumFare };
  const quote = await engineBodaFare({ pickup, destination, stops }, rates, settings.stopFee);
  const roundedFrom = quote.breakdown.roundedFrom;
  return c.json({
    quote: quote.total,
    roundedFrom,
    base: quote.base,
    stopFees: quote.stopFees,
    stopFee: settings.stopFee,
    stops: stops.length,
    distanceKm: Math.round(quote.distanceKm * 10) / 10,
    distanceBasis: "straight_line",
    maximumApplied: quote.breakdown.maximumApplied,
    maxStops,
    offers: available.offers
      ? { ...fareBand(quote.total, settings), ttlMinutes: settings.offerTtlMinutes, maxRaises: settings.maxRaises }
      : null,
  });
});

const fareOfferSchema = z.union([
  z.object({ amount: z.number().int().positive().max(100_000_000) }),
  z.object({ standard: z.literal(true) }),
]);

/** Customer raises their offer (or switches to the app's standard fare) while riders are still deciding. */
orderRoutes.post("/orders/:id/fare-offer", requireRole("customer"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const replay = await replayIdempotent(user.sub, idempotencyKey(c));
  if (replay) return c.json(replay.body as Record<string, unknown>, replay.status as 200);
  const parsed = fareOfferSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (!(await rideExtrasAvailable()).offers) return featureUnavailable(c);
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub) return c.json({ error: "forbidden" }, 403);
  if (order.fare_offer == null || order.fare_offer_quote == null) return c.json({ error: "no_offer", message: "This ride wasn't booked with your own fare." }, 409);
  if (order.stage !== "Create" || order.rider_id) return c.json({ error: "invalid_stage", message: "A rider has already taken this ride." }, 409);
  const limited = await consume(`fare-offer:${user.sub}`, OFFER_RATE_LIMIT.count, OFFER_RATE_LIMIT.windowSeconds);
  if (!limited.allowed) return tooManyRequests(c, limited, "Too many fare changes. Try again shortly.");

  const settings = await getRideExtrasSettings();
  const quote = Number(order.fare_offer_quote);
  const current = Number(order.fare_offer);
  let amount: number;
  if ("standard" in parsed.data) {
    amount = quote;
  } else {
    const checked = validateOffer(parsed.data.amount, fareBand(quote, settings));
    if ("error" in checked) return c.json({ error: "offer_out_of_range", message: checked.error, band: fareBand(quote, settings) }, 400);
    amount = checked.amount;
  }
  if (amount <= current) return c.json({ error: "offer_not_higher", message: "You can only raise your offer while riders are deciding." }, 400);
  if (Number(order.fare_offer_raises ?? 0) >= settings.maxRaises) {
    return c.json({ error: "too_many_raises", message: "You've raised this offer as many times as allowed. Accept a counter or use the standard fare." }, 409);
  }
  const expiresAt = new Date(Date.now() + settings.offerTtlMinutes * 60_000).toISOString();
  const breakdownPatch = await agreedFarePatch(order.fare_breakdown, amount);
  // updated_at is deliberately left alone: it drives the staged visibility
  // radius, and raising the price shouldn't shrink who can see the job.
  const changed = await db.execute({
    sql: `UPDATE orders SET fare_offer = ?, estimated_total = ?, delivery_fee = ?, fare_offer_expires_at = ?,
            fare_offer_raises = fare_offer_raises + 1, time_fee_policy = NULL${breakdownPatch.sql}
          WHERE id = ? AND customer_id = ? AND stage = 'Create' AND rider_id IS NULL AND fare_offer = ?
            AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = ?)`,
    args: [amount, amount, amount, expiresAt, ...breakdownPatch.args, id, user.sub, current, id],
  });
  if (!changed.rowsAffected) return c.json({ error: "invalid_stage", message: "This ride has changed. Refresh and try again." }, 409);
  await snapshotTimeFees(id, amount);
  // Counters at or below the new offer are moot: those riders can simply accept it.
  await db.execute({
    sql: `UPDATE fee_proposals SET status = 'rejected', closed_reason = 'superseded', updated_at = datetime('now')
          WHERE order_id = ? AND kind = 'counter' AND status = 'pending' AND proposed_total <= ?`,
    args: [id, amount],
  });
  await logEvent(id, "Create", amount === quote ? `Customer switched to the standard fare ${formatAmount(amount)}` : `Customer raised their offer to ${formatAmount(amount)}`, user.sub);
  const fresh = (await getOrder(id))!;
  return respondOnce(c, user.sub, id, 200, { order: fresh, fareOffer: offerSummary(fresh, settings), fareCounters: await openCounters(id) });
});

orderRoutes.get("/orders/:id/fare-counters", requireRole("customer"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub) return c.json({ error: "forbidden" }, 403);
  if (order.fare_offer == null) return c.json({ fareOffer: null, counters: [] });
  const settings = await getRideExtrasSettings();
  const open = order.stage === "Create" && !order.rider_id;
  return c.json({ fareOffer: offerSummary(order, settings), counters: open ? await openCounters(id) : [] });
});

const counterSchema = z.object({ amount: z.number().int().positive().max(100_000_000) });

/** A rider answers a customer's offer with their own price. One open counter per rider per ride. */
orderRoutes.post("/orders/:id/fare-counters", requireRole("rider"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const replay = await replayIdempotent(user.sub, idempotencyKey(c));
  if (replay) return c.json(replay.body as Record<string, unknown>, replay.status as 201);
  const parsed = counterSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (!(await rideExtrasAvailable()).offers) return featureUnavailable(c);
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) return c.json({ error: "not_found" }, 404);
  if (order.fare_offer == null || order.fare_offer_quote == null) return c.json({ error: "no_offer", message: "This ride is at a fixed fare." }, 409);
  if (order.stage !== "Create" || order.rider_id) return c.json({ error: "already_claimed", message: "This job has already been taken" }, 409);
  if (await isCarOrder(id)) return c.json({ error: "car_order" }, 403);
  const settings = await getRideExtrasSettings();
  const summary = offerSummary(order, settings)!;
  if (summary.expired) return c.json({ error: "offer_expired", message: "The customer's offer has closed for counters. You can still accept their fare." }, 409);

  const excluded = await db.execute({ sql: "SELECT 1 FROM order_rider_exclusions WHERE order_id = ? AND rider_id = ?", args: [id, user.sub] });
  if (excluded.rows.length) return c.json({ error: "not_eligible", message: "You previously declined this order" }, 403);
  const riderRes = await db.execute({
    sql: "SELECT r.verified, r.is_online, r.subscription_status, r.subscription_paid_through FROM riders r WHERE r.user_id = ?",
    args: [user.sub],
  });
  const rider = riderRes.rows[0] as Row | undefined;
  if (!rider?.verified) return c.json({ error: "not_verified" }, 403);
  if (!rider.is_online) return c.json({ error: "not_online", message: "Go online to answer offers" }, 409);
  if ((await getMonetizationSettings()).subscriptionEnabled && !isSubscriptionCurrent(rider)) {
    return c.json({ error: "subscription_required", message: "Pay your subscription to start taking jobs" }, 403);
  }
  const limited = await consume(`fare-counter:${user.sub}`, COUNTER_RATE_LIMIT.count, COUNTER_RATE_LIMIT.windowSeconds);
  if (!limited.allowed) return tooManyRequests(c, limited, "Too many counters. Try again shortly.");

  const checked = validateOffer(parsed.data.amount, { min: summary.min, max: summary.max });
  if ("error" in checked) return c.json({ error: "counter_out_of_range", message: checked.error.replace("Your offer", "Your counter") }, 400);
  if (checked.amount <= summary.amount) {
    return c.json({ error: "counter_not_higher", message: `That's at or below the customer's offer — just accept ${formatAmount(summary.amount)}.` }, 400);
  }
  // A new counter replaces this rider's previous one.
  await db.execute({
    sql: `UPDATE fee_proposals SET status = 'rejected', closed_reason = 'superseded', updated_at = datetime('now')
          WHERE order_id = ? AND kind = 'counter' AND rider_id = ? AND status = 'pending'`,
    args: [id, user.sub],
  });
  const counterId = newId("fee");
  const expiresAt = new Date(Date.now() + settings.counterTtlSeconds * 1000).toISOString();
  await db.execute({
    sql: `INSERT INTO fee_proposals (id, order_id, previous_total, proposed_total, reason, kind, rider_id, expires_at)
          VALUES (?, ?, ?, ?, NULL, 'counter', ?, ?)`,
    args: [counterId, id, summary.amount, checked.amount, user.sub, expiresAt],
  });
  await logEvent(id, "Create", `A rider countered with ${formatAmount(checked.amount)} (offer ${formatAmount(summary.amount)})`, user.sub);
  await notifyUser(String(order.customer_id), {
    title: "A rider countered your fare",
    body: `${user.name || "A rider"} will take you for ${formatAmount(checked.amount)}. Accept or wait for others.`,
    url: "/ride",
    tag: `fare-counter-${id}`,
  });
  return respondOnce(c, user.sub, id, 201, { counter: { id: counterId, amount: checked.amount, expiresAt } });
});

/** Customer's answer to a rider's counter: accept = that rider is assigned at that price. */
async function decideFareCounter(c: Context, id: string, order: Row, counter: Row, approve: boolean, customerId: string) {
  if (!approve) {
    await db.execute({
      sql: "UPDATE fee_proposals SET status = 'rejected', closed_reason = 'declined', updated_at = datetime('now') WHERE id = ? AND status = 'pending'",
      args: [counter.id as string],
    });
    await logEvent(id, String(order.stage), `Customer declined a counter of ${formatAmount(Number(counter.proposed_total))}`, customerId);
    return c.json({ order: await getOrder(id), fareCounters: await openCounters(id) });
  }
  if (timestampMs(counter.expires_at) <= Date.now()) {
    await db.execute({
      sql: "UPDATE fee_proposals SET status = 'rejected', closed_reason = 'expired', updated_at = datetime('now') WHERE id = ? AND status = 'pending'",
      args: [counter.id as string],
    });
    return c.json({ error: "counter_expired", message: "That counter has expired. Pick another or raise your offer." }, 410);
  }
  if (order.stage !== "Create" || order.rider_id) return c.json({ error: "already_claimed", message: "A rider has already taken this ride." }, 409);
  const riderId = String(counter.rider_id);
  const [riderRow, eligibilityRes] = await Promise.all([
    db.execute({ sql: "SELECT name FROM users WHERE id = ?", args: [riderId] }),
    db.execute({
      sql: "SELECT verified, is_online, subscription_status, subscription_paid_through FROM riders WHERE user_id = ?",
      args: [riderId],
    }),
  ]);
  const riderEligibility = eligibilityRes.rows[0] as Row | undefined;
  const subRequired = (await getMonetizationSettings()).subscriptionEnabled;
  if (!riderEligibility?.verified || !riderEligibility?.is_online || (subRequired && !isSubscriptionCurrent(riderEligibility))) {
    await db.execute({
      sql: "UPDATE fee_proposals SET status = 'rejected', closed_reason = 'expired', updated_at = datetime('now') WHERE id = ? AND status = 'pending'",
      args: [counter.id as string],
    });
    return c.json({ error: "rider_unavailable", message: "That rider is no longer eligible or online. Pick another counter." }, 409);
  }
  const assigned = await assignRider(id, order, riderId, String(riderRow.rows[0]?.name ?? "rider"), false);
  if (!assigned) {
    await db.execute({
      sql: "UPDATE fee_proposals SET status = 'rejected', closed_reason = 'expired', updated_at = datetime('now') WHERE id = ? AND status = 'pending'",
      args: [counter.id as string],
    });
    return c.json({ error: "rider_unavailable", message: "That rider just took another job. Pick another counter." }, 409);
  }
  const amount = Number(counter.proposed_total);
  const breakdownPatch = await agreedFarePatch(order.fare_breakdown, amount);
  // The agreed fare is what escrow charges: estimated_total + delivery_fee carry it into /fund.
  await db.execute({
    sql: `UPDATE orders SET fare_offer = ?, estimated_total = ?, delivery_fee = ?, time_fee_policy = NULL, updated_at = datetime('now')${breakdownPatch.sql}
          WHERE id = ? AND rider_id = ? AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = ?)`,
    args: [amount, amount, amount, ...breakdownPatch.args, id, riderId, id],
  });
  await snapshotTimeFees(id, amount);
  await db.execute({ sql: "UPDATE fee_proposals SET status = 'approved', updated_at = datetime('now') WHERE id = ?", args: [counter.id as string] });
  await db.execute({
    sql: `UPDATE fee_proposals SET status = 'rejected', closed_reason = 'superseded', updated_at = datetime('now')
          WHERE order_id = ? AND kind = 'counter' AND status = 'pending'`,
    args: [id],
  });
  await logEvent(id, "Match", `Fare agreed at ${formatAmount(amount)} (rider's counter)`, customerId);
  await notifyUser(riderId, { title: "Your counter was accepted", body: `The customer accepted ${formatAmount(amount)}. Head to the pickup once they pay.`, url: `/jobs/${id}`, tag: `fare-agreed-${id}` });
  return c.json({ order: await getOrder(id) });
}

orderRoutes.get("/orders/:id/stops", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub && order.rider_id !== user.sub && user.role !== "admin") return c.json({ error: "forbidden" }, 403);
  return c.json({ stops: await loadStops(id) });
});

/** Rider progress through a multi-stop ride: arrive at the next stop, then continue. Only while the passenger is aboard. */
async function progressStop(c: Context, action: "arrived" | "continue") {
  if (!(await rideExtrasAvailable()).stops) return featureUnavailable(c);
  const id = c.req.param("id") as string;
  const position = Number(c.req.param("position"));
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) return c.json({ error: "not_found" }, 404);
  try {
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.stage !== "PickedUp") return c.json({ error: "invalid_stage", message: "Stops start once the passenger is picked up." }, 409);
  const stops = await loadStops(id);
  const stop = stops.find((s) => s.position === position);
  if (!stop) return c.json({ error: "not_found", message: "No such stop on this ride." }, 404);
  const label = stop.area || stop.address || `stop ${position}`;
  if (action === "arrived") {
    const next = stops.find((s) => s.status !== "done");
    if (!next || next.position !== position || next.status !== "pending") {
      return c.json({ error: "out_of_order", message: next ? `Next is stop ${next.position}.` : "All stops are done." }, 409);
    }
    const res = await db.execute({
      sql: "UPDATE order_stops SET status = 'arrived', arrived_at = datetime('now') WHERE order_id = ? AND position = ? AND status = 'pending'",
      args: [id, position],
    });
    if (!res.rowsAffected) return c.json({ error: "out_of_order" }, 409);
    await logEvent(id, "PickedUp", `Arrived at stop ${position}: ${label}`, user.sub);
    await notifyUser(String(order.customer_id), { title: `Stop ${position}`, body: `You're at ${label}. Tell your rider when to continue.`, url: "/ride", tag: `ride-stop-${id}` });
  } else {
    if (stop.status !== "arrived") return c.json({ error: "out_of_order", message: "Mark the stop as arrived first." }, 409);
    const res = await db.execute({
      sql: "UPDATE order_stops SET status = 'done', departed_at = datetime('now') WHERE order_id = ? AND position = ? AND status = 'arrived'",
      args: [id, position],
    });
    if (!res.rowsAffected) return c.json({ error: "out_of_order" }, 409);
    const remaining = stops.filter((s) => s.position > position).length;
    await logEvent(id, "PickedUp", remaining ? `Left stop ${position}, heading to stop ${position + 1}` : `Left stop ${position}, heading to the destination`, user.sub);
  }
  await db.execute({ sql: "UPDATE orders SET updated_at = datetime('now') WHERE id = ?", args: [id] });
  return c.json({ stops: await loadStops(id), order: await getOrder(id) });
}

orderRoutes.post("/orders/:id/stops/:position/arrived", requireRole("rider"), (c) => progressStop(c, "arrived"));
orderRoutes.post("/orders/:id/stops/:position/continue", requireRole("rider"), (c) => progressStop(c, "continue"));

// A rider explaining a fee bump may not be comfortable typing it in
// English — this carries the reason as raw audio instead of transcribing
// it, since transcription of a non-English recording just produces
// gibberish text (see the order-level voice-note handling above, same
// reasoning). Sent as its own request right after the proposal is
// created, since the proposal itself is JSON and this is multipart.
orderRoutes.post("/orders/:id/fee-proposals/:proposalId/voice-note", async (c) => {
  const id = c.req.param("id");
  const proposalId = c.req.param("proposalId");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }

  const propRes = await db.execute({
    sql: "SELECT id FROM fee_proposals WHERE id = ? AND order_id = ?",
    args: [proposalId, id],
  });
  if (!propRes.rows[0]) return c.json({ error: "not_found" }, 404);

  const form = await c.req.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof File)) return c.json({ error: "missing_audio" }, 400);
  if (!ALLOWED_VOICE_NOTE_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type" }, 400);
  if (file.size > MAX_VOICE_NOTE_BYTES) return c.json({ error: "file_too_large" }, 400);

  const ext = extensionForMime(file.type, "webm");
  const key = `orders/${id}/fee-proposals/${proposalId}/voice-note.${ext}`;
  const bucket = getR2Bucket();
  await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });

  await db.execute({
    sql: "UPDATE fee_proposals SET reason_voice_key = ?, updated_at = datetime('now') WHERE id = ?",
    args: [key, proposalId],
  });

  return c.json({ order: await getOrder(id) });
});

orderRoutes.get("/orders/:id/fee-proposals/:proposalId/voice-note", async (c) => {
  const id = c.req.param("id");
  const proposalId = c.req.param("proposalId");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub && order.rider_id !== user.sub && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) {
    return c.json({ error: "not_found" }, 404);
  }

  const propRes = await db.execute({
    sql: "SELECT reason_voice_key FROM fee_proposals WHERE id = ? AND order_id = ?",
    args: [proposalId, id],
  });
  const key = (propRes.rows[0] as Row | undefined)?.reason_voice_key as string | null | undefined;
  if (!key) return c.json({ error: "not_found" }, 404);

  const bucket = getR2Bucket();
  const object = await bucket.get(key);
  if (!object) return c.json({ error: "not_found" }, 404);

  return new Response(object.body, {
    headers: uploadResponseHeaders(object.httpMetadata?.contentType, "audio/webm"),
  });
});

// ---------------------------------------------------------------------------
// Deliver / Handover / Settle
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Live rider location — powers the customer-facing tracking map (see
// apps/customer/components/LiveTrackingMap.tsx). Only ever called by the
// rider app's ActiveJourneyTracking for an assigned active journey;
// pings land here at the admin's configured interval while Peebee is open,
// so this deliberately writes straight to
// the row rather than going through touchOrder — bumping updated_at on
// every GPS tick would make "last updated" misleading everywhere else
// the field is used (admin order lists, etc).
// ---------------------------------------------------------------------------

const orderLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

orderRoutes.post("/orders/:id/location", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (["Settle", "Create", "Cancelled", "Handover"].includes(order.stage as string)) {
    return c.json({ error: "invalid_stage", message: `No active journey to track at stage ${order.stage}` }, 409);
  }

  const parsed = orderLocationSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (!(await getRideTrackingSettings()).enabled) return c.json({ error: "tracking_disabled" }, 409);
  // A relay's last rider isn't carrying the parcel until they collect it from the matatu.
  if (await relayAwaitingCollection(id)) return c.json({ ok: true });

  await db.execute({
    sql: "UPDATE orders SET rider_lat = ?, rider_lng = ?, rider_location_updated_at = datetime('now') WHERE id = ? AND rider_id = ? AND stage NOT IN ('Settle', 'Create', 'Cancelled', 'Handover')",
    args: [parsed.data.lat, parsed.data.lng, id, user.sub],
  });
  // The first ping after a rider takes the job shows how far they had to come to reach the pickup (long-pickup compensation).
  if (order.pickup_lat != null && order.pickup_lng != null && order.pickup_distance_km == null && (await hasColumn("orders", "pickup_distance_km"))) {
    await db.execute({
      sql: "UPDATE orders SET pickup_distance_km = ? WHERE id = ? AND pickup_distance_km IS NULL",
      args: [Math.round(haversineKm(parsed.data.lat, parsed.data.lng, Number(order.pickup_lat), Number(order.pickup_lng)) * 10) / 10, id],
    });
  }

  return c.json({ ok: true });
});

const deliverSchema = z.object({ etaMinutes: z.number().int().positive().optional() });

orderRoutes.get("/orders/:id/bundle-issue/:issueId/refund-quote", requireRole("customer"), async (c) => {
  if (!(await hasTable("bundle_delivery_issues"))) return c.json({ error: "issue_unavailable" }, 503);
  const order = await getOrder(c.req.param("id")!);
  if (!order) return c.json({ error: "not_found" }, 404);
  try { assertCustomer(order, c.get("user").sub); }
  catch (error) { if (error instanceof HttpError) return c.json({ error: error.message }, error.status); throw error; }
  const issue = (await db.execute({ sql: `SELECT i.*,o.list_id,o.estimated_total,o.final_total,o.delivery_fee FROM bundle_delivery_issues i
    JOIN orders o ON o.id=i.order_id WHERE i.id=? AND i.bundle_id=? AND o.customer_id=? AND o.environment=? AND i.status IN ('pending','waiting')`,
    args: [c.req.param("issueId")!, String(order.delivery_bundle_id), String(order.customer_id), String(order.environment)] })).rows[0];
  if (!issue) return c.json({ error: "issue_changed" }, 409);
  const quote=await quoteIssue(issue);
  if(issue.kind!=="delay" || "support" in quote) return c.json(quote);
  const {bundleShortfallPolicy}=await getDeliverySettings();
  const fee=await combinedFare(String(order.delivery_bundle_id));
  return c.json({...quote,separateCharge:bundleShortfallPolicy==="support" && !issue.funding_approved_by ? null:bundleShortfallPolicy==="customer_approval"?fee:0});
});

orderRoutes.post("/orders/:id/bundle-issue/:issueId/resume",requireRole("customer"),async c=>{
  if(!await hasTable("bundle_return_payments")) return c.json({error:"unavailable"},503);
  const order=await getOrder(c.req.param("id")!);
  const customer=c.get("user").sub;
  if(!order?.delivery_bundle_id || order.customer_id!==customer || order.environment!==await getPlatformEnvironment()) return c.json({error:"forbidden"},403);
  const bundle=String(order.delivery_bundle_id);
  const issue=c.req.param("issueId")!;
  const changes=await executeBatch([
    {sql:`UPDATE bundle_delivery_issues SET status='resolved',updated_at=datetime('now') WHERE id=? AND bundle_id=? AND status='pending'
      AND no_response_action='return_store' AND kind='delay' AND EXISTS (SELECT 1 FROM bundle_return_payments WHERE issue_id=?)
      AND NOT EXISTS(SELECT 1 FROM orders WHERE delivery_bundle_id=? AND stage!='Cancelled' AND rider_id IS NOT NULL)`,args:[issue,bundle,issue,bundle]},
    {sql:"UPDATE orders SET stage='Match',matching_mode='first_to_claim',matching_deadline_at=NULL,updated_at=datetime('now') WHERE changes()=1 AND delivery_bundle_id=? AND stage IN ('Shop','Substitute','Approve') AND rider_id IS NULL",args:[bundle]},
  ]);
  if(!changes[0]) return c.json({error:"changed"},409);
  return c.json({ok:true});
});

orderRoutes.post("/orders/:id/bundle-issue/:issueId/decision",requireRole("customer"),async c=>{
  if(!await hasTable("bundle_resolutions")) return c.json({error:"unavailable"},503);
  const input=z.object({decision:z.enum(["refund","separate"]),amount:z.number().int().nonnegative(),charge:z.number().int().nonnegative()}).safeParse(await c.req.json().catch(()=>null));
  if(!input.success) return c.json({error:"invalid_decision"},400);
  const order=await getOrder(c.req.param("id")!);
  if(!order?.delivery_bundle_id || order.customer_id!==c.get("user").sub || order.environment!==await getPlatformEnvironment()) return c.json({error:"forbidden"},403);
  try {
    return c.json(await resolveIssue(String(order.delivery_bundle_id),c.req.param("issueId")!,c.get("user").sub,order.environment as "live"|"sandbox",input.data));
  } catch(error){
    if(!(error instanceof ShoppingConflict)) console.error("Bundle transaction failed",error);
    return c.json({error:"resolution_failed",message:error instanceof ShoppingConflict?error.message:"Could not confirm the change. Refresh and check your wallet or contact support."},409);
  }
});

orderRoutes.post("/orders/:id/bundle-return", requireRole("rider"), async (c) => {
  if (!(await hasTable("bundle_custody_returns"))) return c.json({ error: "return_unavailable" }, 503);
  const order = await getOrder(c.req.param("id")!);
  if (!order) return c.json({ error: "not_found" }, 404);
  try { assertRider(order, c.get("user").sub); }
  catch (error) { if (error instanceof HttpError) return c.json({ error: error.message }, error.status); throw error; }
  if (!order.delivery_bundle_id || (!order.store_id && !order.restaurant_id)) return c.json({ error: "return_unavailable", message: "Contact support to arrange this return." }, 409);
  const open = (await db.execute({ sql: "SELECT id,code FROM bundle_custody_returns WHERE order_id=? AND rider_id=? AND status='requested'", args: [String(order.id), c.get("user").sub] })).rows[0];
  if (open) return c.json({ id: open.id, code: open.code });
  const id = newId("return"), code = newPin();
  let created;
  try { created = await db.execute({ sql: `INSERT INTO bundle_custody_returns(id,order_id,issue_id,rider_id,code)
    SELECT ?,o.id,i.id,o.rider_id,? FROM orders o JOIN bundle_pickup_confirmations p ON p.order_id=o.id AND p.rider_id=o.rider_id
    JOIN bundle_delivery_issues i ON i.bundle_id=o.delivery_bundle_id AND i.status IN ('pending','waiting')
    JOIN orders affected ON affected.id=i.order_id AND affected.customer_id=o.customer_id AND affected.environment=o.environment
    WHERE o.id=? AND o.rider_id=? AND o.stage IN ('Shop','Approve','Substitute')
    AND (i.no_response_action IS NULL OR i.no_response_action='return_store')
    AND NOT EXISTS (SELECT 1 FROM bundle_custody_returns r WHERE r.order_id=o.id AND r.status='requested') ORDER BY i.no_response_action IS NULL,i.created_at LIMIT 1`, args: [id, code, String(order.id), c.get("user").sub] }); }
  catch (error) {
    const existing = (await db.execute({ sql: "SELECT id,code FROM bundle_custody_returns WHERE order_id=? AND rider_id=? AND status='requested'", args: [String(order.id), c.get("user").sub] })).rows[0];
    if (existing) return c.json({ id: existing.id, code: existing.code });
    throw error;
  }
  if (!created.rowsAffected) {
    const existing = (await db.execute({ sql: "SELECT id,code FROM bundle_custody_returns WHERE order_id=? AND rider_id=? AND status='requested'", args: [String(order.id), c.get("user").sub] })).rows[0];
    if (existing) return c.json({ id: existing.id, code: existing.code });
    return c.json({ error: "return_unavailable", message: "The pickup or issue changed. Refresh and contact support." }, 409);
  }
  return c.json({ id, code }, 201);
});

orderRoutes.get("/merchants/me/bundle-returns", async (c) => {
  if (!(await hasTable("bundle_custody_returns")) || !(await hasColumn("orders", "store_id")) || !(await hasTable("stores")) || !(await hasTable("merchant_members"))) return c.json({ returns: [] });
  const rows = await db.execute({ sql: `SELECT r.id,r.order_id,r.created_at,o.pickup_area
    FROM bundle_custody_returns r JOIN orders o ON o.id=r.order_id JOIN stores s ON s.id=o.store_id
    JOIN merchant_members m ON m.merchant_id=s.merchant_id AND m.user_id=? AND m.status='active' AND (m.role!='cashier' OR (s.outlet_id IS NOT NULL AND m.outlet_id=s.outlet_id))
    WHERE r.status='requested' AND o.environment=? ORDER BY r.created_at`, args: [c.get("user").sub, await getPlatformEnvironment()] });
  return c.json({ returns: rows.rows });
});

orderRoutes.post("/merchants/me/bundle-returns/:returnId/receive", async (c) => {
  if (!(await hasTable("bundle_custody_returns")) || !(await hasColumn("orders", "store_id")) || !(await hasTable("stores")) || !(await hasTable("merchant_members"))) return c.json({ error: "return_unavailable" }, 503);
  const parsed = z.object({ code: z.string().length(4) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const user = c.get("user").sub;
  const limit = await consume(`bundle-return:${user}`, 10, 60);
  if (!limit.allowed) return tooManyRequests(c, limit, "Too many attempts. Try again shortly.");
  const returnId = c.req.param("returnId")!;
  const changed = await executeBatch([{ sql: `UPDATE bundle_custody_returns SET status='received',received_by=?,received_at=datetime('now')
    WHERE id=? AND code=? AND status='requested' AND EXISTS (SELECT 1 FROM orders o JOIN stores s ON s.id=o.store_id JOIN merchant_members m ON m.merchant_id=s.merchant_id
      WHERE o.id=bundle_custody_returns.order_id AND o.rider_id=bundle_custody_returns.rider_id AND EXISTS (SELECT 1 FROM bundle_pickup_confirmations p WHERE p.order_id=o.id AND p.rider_id=o.rider_id) AND m.user_id!=o.rider_id AND m.user_id!=o.customer_id AND o.environment=? AND m.user_id=? AND m.status='active' AND (m.role!='cashier' OR (s.outlet_id IS NOT NULL AND m.outlet_id=s.outlet_id)))`, args: [user, returnId, parsed.data.code, await getPlatformEnvironment(), user] },
    { sql: `DELETE FROM bundle_pickup_confirmations WHERE changes()=1 AND order_id=(SELECT order_id FROM bundle_custody_returns WHERE id=? AND status='received' AND received_by=?) AND rider_id=(SELECT rider_id FROM bundle_custody_returns WHERE id=?)`, args: [returnId, user, returnId] },
    { sql: `INSERT INTO order_events(id,order_id,stage,note,actor_id) SELECT ?,order_id,'Shop','Store confirmed the item was returned',? FROM bundle_custody_returns WHERE id=? AND status='received' AND received_by=? AND changes()=1`, args: [newId("evt"), user, returnId, user] }]);
  if (!changed[0]) return c.json({ error: "return_not_found", message: "The return or handoff code is not valid." }, 409);
  await finishBundleReturns().catch(error=>console.error("Return payout queued for retry",error));
  const returned = (await db.execute({ sql: `SELECT r.order_id,r.rider_id,o.customer_id,o.pickup_area FROM bundle_custody_returns r JOIN orders o ON o.id=r.order_id WHERE r.id=?`, args: [returnId] })).rows[0];
  if (returned) await Promise.allSettled([
    notifyUser(String(returned.rider_id), { title: "Store confirmed return", body: `The item was received at ${returned.pickup_area ?? "the store"}.`, url: `/jobs/${returned.order_id}`, tag: `bundle-return-${returnId}` }),
    notifyUser(String(returned.customer_id), { title: "Item returned to the store", body: `The rider returned an item to ${returned.pickup_area ?? "the store"}.`, url: `/orders/${returned.order_id}`, tag: `bundle-return-${returnId}` }),
  ]);
  return c.json({ ok: true });
});

orderRoutes.post("/orders/:id/bundle-issue", requireRole("rider"), async (c) => {
  if (!(await hasTable("bundle_delivery_issues"))) return c.json({ error: "issue_unavailable" }, 503);
  const id = c.req.param("id")!;
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try { assertRider(order, c.get("user").sub); }
  catch (error) { if (error instanceof HttpError) return c.json({ error: error.message }, error.status); throw error; }
  if (!order.delivery_bundle_id || !["Shop", "Approve", "Substitute"].includes(String(order.stage))) return c.json({ error: "invalid_stage" }, 409);
  if ((!order.store_id && !order.restaurant_id) || order.payment_rail !== "escrow") return c.json({error:"support_required",message:"For cash or non-store orders, contact support before changing a pickup."},409);
  const parsed = z.object({ kind: z.enum(["delay", "unavailable"]), detail: z.string().trim().min(1).max(300), itemId: z.string().min(1).optional(), quantity: z.number().int().positive().optional() }).refine((value) => value.kind !== "unavailable" || (!!value.itemId && !!value.quantity), { message: "Choose the unavailable item and quantity." }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (parsed.data.kind === "unavailable") {
    const item = await db.execute({ sql: "SELECT 1 FROM list_items WHERE id=? AND list_id=? AND quantity>=?", args: [parsed.data.itemId!, String(order.list_id), parsed.data.quantity!] });
    if (!item.rows.length) return c.json({ error: "invalid_item", message: "Choose an item and quantity from this pickup." }, 400);
  }
  const issueId = newId("issue");
  let created: number[];
  try { created = await executeBatch([{ sql: `INSERT INTO bundle_delivery_issues(id,order_id,bundle_id,rider_id,kind,detail,item_id,unavailable_quantity)
    SELECT ?,id,delivery_bundle_id,rider_id,?,?,?,? FROM orders WHERE id=? AND rider_id=? AND stage IN ('Shop','Approve','Substitute')
    AND (? IS NULL OR EXISTS (SELECT 1 FROM list_items li WHERE li.id=? AND li.list_id=orders.list_id AND li.quantity>=?))
    AND NOT EXISTS (SELECT 1 FROM bundle_delivery_issues WHERE bundle_id=orders.delivery_bundle_id AND status!='resolved')
    AND NOT EXISTS (SELECT 1 FROM bundle_pickup_confirmations WHERE order_id=orders.id)
    AND NOT EXISTS(SELECT 1 FROM orders b WHERE b.delivery_bundle_id=orders.delivery_bundle_id AND b.stage NOT IN ('Shop','Substitute','Approve','Cancelled'))`, args: [issueId, parsed.data.kind, parsed.data.detail, parsed.data.itemId ?? null, parsed.data.quantity ?? null, id, c.get("user").sub, parsed.data.itemId ?? null, parsed.data.itemId ?? null, parsed.data.quantity ?? null] }, requireChangedRow,
    ]); }
  catch (error) {
    const open = await db.execute({ sql: "SELECT 1 FROM bundle_delivery_issues WHERE bundle_id=? AND status IN ('pending','waiting')", args: [String(order.delivery_bundle_id)] });
    if ((await db.execute({sql:"SELECT 1 FROM bundle_pickup_confirmations WHERE order_id=?",args:[id]})).rows.length) return c.json({error:"already_collected"},409);
    if (open.rows.length) return c.json({ error: "issue_exists", message: "This pickup already has an unresolved issue." }, 409);
    if (String(error).includes("abort_atomic_write")) return c.json({error:"pickup_changed"},409);
    throw error;
  }
  if (!created[0]) return c.json({ error: "issue_exists" }, 409);
  await notifyUser(String(order.customer_id), { title: parsed.data.kind === "delay" ? "A store is delayed" : "An item is unavailable", body: `${order.pickup_area ?? "A store"}: ${parsed.data.detail}`, url: `/orders/${id}`, tag: `bundle-issue-${id}` }).catch(() => {});
  return c.json({ issueId }, 201);
});

orderRoutes.post("/orders/:id/bundle-issue/:issueId/wait", requireRole("customer"), async (c) => {
  if (!(await hasTable("bundle_delivery_issues"))) return c.json({ error: "issue_unavailable" }, 503);
  const order = await getOrder(c.req.param("id")!);
  if (!order) return c.json({ error: "not_found" }, 404);
  try { assertCustomer(order, c.get("user").sub); }
  catch (error) { if (error instanceof HttpError) return c.json({ error: error.message }, error.status); throw error; }
  const updated = await db.execute({ sql: "UPDATE bundle_delivery_issues SET status='waiting',updated_at=datetime('now') WHERE id=? AND bundle_id=? AND kind='delay' AND status='pending' AND no_response_action IS NULL AND EXISTS (SELECT 1 FROM orders o WHERE o.id=bundle_delivery_issues.order_id AND o.customer_id=? AND o.environment=?)", args: [c.req.param("issueId")!, String(order.delivery_bundle_id), String(order.customer_id), String(order.environment)] });
  if (!updated.rowsAffected) return c.json({ error: "issue_changed" }, 409);
  if (order.rider_id) await notifyUser(String(order.rider_id), { title: "Customer chose to wait", body: "The customer wants the combined delivery together.", url: `/jobs/${order.id}`, tag: `bundle-wait-${order.id}` }).catch(() => {});
  return c.json({ ok: true });
});

orderRoutes.post("/orders/:id/bundle-issue/:issueId/resolved", requireRole("rider"), async (c) => {
  if (!(await hasTable("bundle_delivery_issues"))) return c.json({ error: "issue_unavailable" }, 503);
  const order = await getOrder(c.req.param("id")!);
  if (!order) return c.json({ error: "not_found" }, 404);
  try { assertRider(order, c.get("user").sub); }
  catch (error) { if (error instanceof HttpError) return c.json({ error: error.message }, error.status); throw error; }
  const updated = await db.execute({ sql: "UPDATE bundle_delivery_issues SET status='resolved',updated_at=datetime('now') WHERE id=? AND order_id=? AND rider_id=? AND kind='delay' AND status='waiting'", args: [c.req.param("issueId")!, String(order.id), c.get("user").sub] });
  if (!updated.rowsAffected) return c.json({ error: "issue_changed" }, 409);
  return c.json({ ok: true });
});

orderRoutes.post("/orders/:id/confirm-pickup", requireRole("rider"), async (c) => {
  if (!(await hasTable("bundle_pickup_confirmations"))) return c.json({ error: "pickup_unavailable" }, 503);
  const id = c.req.param("id")!;
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try { assertRider(order, c.get("user").sub); }
  catch (error) { if (error instanceof HttpError) return c.json({ error: error.message }, error.status); throw error; }
  if (!order.delivery_bundle_id || !["Shop", "Approve"].includes(String(order.stage))) {
    return c.json({ error: "invalid_stage", message: "This pickup cannot be confirmed yet." }, 409);
  }
  if (await hasTable("bundle_delivery_issues") && (await db.execute({ sql: "SELECT 1 FROM bundle_delivery_issues WHERE order_id=? AND status IN ('pending','waiting')", args: [id] })).rows.length) return c.json({ error: "issue_pending", message: "Resolve the pickup issue before confirming collection." }, 409);
  const pending = await db.execute({ sql: "SELECT 1 FROM substitutions WHERE order_id=? AND status='pending' UNION ALL SELECT 1 FROM fee_proposals WHERE order_id=? AND status='pending' LIMIT 1", args: [id, id] });
  if (pending.rows.length) return c.json({ error: "approval_required", message: "Wait for the customer to resolve changes before confirming pickup." }, 409);
  try { await assertListPurchasesReadyForDelivery(id); }
  catch (error) { return c.json({ error: "list_purchase_incomplete", message: error instanceof Error ? error.message : "Merchant purchases are incomplete." }, 409); }
  const issueGuard = await hasTable("bundle_delivery_issues") ? "AND NOT EXISTS (SELECT 1 FROM bundle_delivery_issues WHERE bundle_id=orders.delivery_bundle_id AND status!='resolved' AND no_response_action IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM bundle_delivery_issues WHERE order_id=orders.id AND status IN ('pending','waiting'))" : "";
  const result = await db.execute({ sql: `INSERT INTO bundle_pickup_confirmations(order_id,rider_id) SELECT id,rider_id FROM orders WHERE id=? AND rider_id=? AND stage IN ('Shop','Approve') AND NOT EXISTS (SELECT 1 FROM substitutions WHERE order_id=orders.id AND status='pending') AND NOT EXISTS (SELECT 1 FROM fee_proposals WHERE order_id=orders.id AND status='pending') ${issueGuard} ON CONFLICT(order_id) DO UPDATE SET valid=1,rider_id=excluded.rider_id,collected_at=datetime('now')`, args: [id, c.get("user").sub] });
  if (!result.rowsAffected) return c.json({ error: "order_changed", message: "This pickup changed. Refresh and try again." }, 409);
  return c.json({ ok: true });
});

orderRoutes.post("/orders/:id/food-pickup", requireRole("rider"), async (c) => {
  if (!(await hasColumn("orders", "food_seller_status"))) {
    return c.json({ error: "food_lifecycle_unavailable" }, 503);
  }
  const id = c.req.param("id")!;
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.environment !== (await getPlatformEnvironment())) return c.json({ error: "not_found" }, 404);
  try { assertRider(order, user.sub); }
  catch (e) { if (e instanceof HttpError) return c.json({ error: e.message }, e.status); throw e; }
  if (!order.restaurant_id) return c.json({ error: "not_food_order" }, 400);
  if (!["Shop", "Substitute", "Approve"].includes(String(order.stage))) {
    return c.json({ error: "invalid_stage", message: `Cannot confirm pickup from stage ${order.stage}` }, 409);
  }
  const parsed = z.object({
    pickupCode: z.string().min(4).max(12),
    bagsCount: z.number().int().min(1).max(20).optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const sellerStatus = String(order.food_seller_status ?? "");
  if (!["ready", "picked_up"].includes(sellerStatus) || !order.food_pickup_code) {
    return c.json({ error: "seller_not_ready", message: "Wait for the restaurant to mark the order ready for pickup." }, 409);
  }
  if (parsed.data.pickupCode !== String(order.food_pickup_code)) {
    return c.json({ error: "invalid_pickup_code", message: "Pickup code does not match the restaurant's handover code." }, 409);
  }
  const nextStatus = order.food_pickup_seller_confirmed_at ? "picked_up" : "ready";
  await db.execute({
    sql: `UPDATE orders SET food_pickup_rider_confirmed_at = COALESCE(food_pickup_rider_confirmed_at, datetime('now')),
          food_seller_status = ?, food_bags_count = COALESCE(?, food_bags_count), updated_at = datetime('now')
          WHERE id = ? AND rider_id = ?`,
    args: [nextStatus, parsed.data.bagsCount ?? null, id, user.sub],
  });
  await db.execute({
    sql: `UPDATE merchant_payments SET rider_confirmed_at = COALESCE(rider_confirmed_at, datetime('now')),
          updated_at = datetime('now') WHERE order_id = ? AND status IN ('awaiting_confirmation', 'held')`,
    args: [id],
  });
  await logEvent(id, String(order.stage), "Rider confirmed food pickup with handover code", user.sub);
  return c.json({ ok: true, dualConfirmed: Boolean(order.food_pickup_seller_confirmed_at) });
});

/** Sender-to-rider physical pickup confirmation for goods parcels (direct & relay leg 1). */
orderRoutes.post("/orders/:id/parcel-pickup", requireRole("rider"), async (c) => {
  if (!(await hasColumn("orders", "parcel_pickup_code"))) {
    return c.json({ error: "parcel_pickup_unavailable" }, 503);
  }
  const id = c.req.param("id")!;
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.type !== "parcel" || order.is_ride) {
    return c.json({ error: "not_parcel_order" }, 400);
  }
  if (!["Shop", "Substitute", "Approve"].includes(String(order.stage))) {
    return c.json({ error: "invalid_stage", message: `Cannot confirm parcel pickup from stage ${order.stage}` }, 409);
  }
  const parsed = z.object({ pickupCode: z.string().trim().min(4).max(12) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (!order.parcel_pickup_code || parsed.data.pickupCode !== String(order.parcel_pickup_code)) {
    return c.json({ error: "invalid_pickup_code", message: "Pickup code does not match the sender's code." }, 400);
  }
  await db.execute({
    sql: `UPDATE orders SET parcel_pickup_confirmed_at = COALESCE(parcel_pickup_confirmed_at, datetime('now')),
          parcel_pickup_confirmed_by = COALESCE(parcel_pickup_confirmed_by, ?),
          parcel_custody_state = 'with_rider', updated_at = datetime('now')
          WHERE id = ? AND rider_id = ?`,
    args: [user.sub, id, user.sub],
  });
  await logEvent(id, String(order.stage), "Rider confirmed parcel pickup with sender code", user.sub);
  return c.json({ ok: true, custodyState: "with_rider" });
});

orderRoutes.post("/orders/:id/deliver", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) {
    return c.json({ error: "not_found" }, 404);
  }
  if (!["Shop", "Substitute", "Approve"].includes(order.stage as string)) {
    return c.json({ error: "invalid_stage", message: `Cannot start delivery from stage ${order.stage}` }, 409);
  }
  if (order.is_ride && await isVipContract(id, String(order.environment))) {
    const reserved = (await db.execute({
      sql: `SELECT 1 FROM vip_reservations r JOIN vip_vehicle_inventory i ON i.vehicle_id = r.vehicle_id AND i.environment = r.environment
            JOIN vehicles v ON v.id = r.vehicle_id AND v.status = 'approved'
            JOIN vehicle_assignments a ON a.id = r.assignment_id AND a.status = 'active' AND a.driver_id = r.driver_id AND a.vehicle_id = r.vehicle_id
            JOIN car_partners d ON d.user_id = r.driver_id AND d.driver_status = 'approved'
            WHERE r.order_id = ? AND r.environment = ? AND r.driver_id = ? AND r.reserve_from <= ? AND r.reserve_until > ?
              AND i.verified_by IS NOT NULL AND i.verification_expires_at >= r.reserve_until
              AND date(d.licence_expiry) >= date(r.reserve_until) AND d.licence_key IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM orders busy WHERE busy.id <> r.order_id AND busy.environment = r.environment
                AND busy.rider_id = r.driver_id AND busy.stage IN ('Deliver', 'Arrived', 'PickedUp', 'Handover'))`,
      args: [id, String(order.environment), user.sub, new Date().toISOString(), new Date().toISOString()],
    })).rows[0];
    if (!reserved) return c.json({ error: "vip_departure_unavailable", message: "Confirm the reserved service window, verified vehicle and chauffeur before departure. Contact support if the assignment has changed." }, 409);
  }
  const { assertCarpoolOrderStageAllowed } = await import("../car/carpool.js");
  const carpoolDeliverCheck = await assertCarpoolOrderStageAllowed(order, "deliver");
  if (!carpoolDeliverCheck.ok) return c.json({ error: carpoolDeliverCheck.error, message: carpoolDeliverCheck.message }, carpoolDeliverCheck.status);

  const parsed = deliverSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const pickupGate = !!order.delivery_bundle_id && await hasTable("bundle_pickup_confirmations");
  if (pickupGate) {
    const missing = await db.execute({ sql: `SELECT 1 FROM orders o WHERE o.delivery_bundle_id=? AND o.stage!='Cancelled' AND (NOT EXISTS (SELECT 1 FROM bundle_pickup_confirmations p WHERE p.order_id=o.id AND p.rider_id=o.rider_id AND p.valid=1) OR EXISTS (SELECT 1 FROM bundle_custody_returns cr WHERE cr.order_id=o.id AND cr.status='requested') OR EXISTS (SELECT 1 FROM bundle_delivery_issues bi WHERE bi.order_id=o.id AND bi.status!='resolved') OR EXISTS (SELECT 1 FROM substitutions s WHERE s.order_id=o.id AND s.status='pending') OR EXISTS (SELECT 1 FROM fee_proposals f WHERE f.order_id=o.id AND f.status='pending')) LIMIT 1`, args: [String(order.delivery_bundle_id)] });
    if (missing.rows.length) return c.json({ error: "pickups_incomplete", message: "Confirm every pickup before starting delivery." }, 409);
  }

  if (order.type === "shopping") {
    const pending = await db.execute({ sql: "SELECT 1 FROM substitutions WHERE order_id=? AND status='pending' UNION ALL SELECT 1 FROM fee_proposals WHERE order_id=? AND status='pending' LIMIT 1", args: [id, id] });
    if (pending.rows.length) return c.json({ error: "approval_required", message: "Wait for the customer to resolve the proposed item and price changes before delivery." }, 409);
    if (isConcierge(order) && order.payment_rail === "escrow") {
      const funding = await shoppingFunding(order);
      if (funding.pending || orderTotal(order) > funding.budget) return c.json({ error: "shopping_budget", message: "The agreed total is not fully funded. Agree a price within the paid budget before delivery." }, 409);
    }
  }

  if (order.type === "shopping" && order.funds_model === "merchant_allocations_v1") {
    const allocation = await db.execute({
      sql: `SELECT b.principal_funded, b.principal_allocated,
                   (SELECT COUNT(*) FROM merchant_payments mp
                    WHERE mp.order_id=b.order_id AND mp.status='awaiting_confirmation') AS awaiting
            FROM order_budgets b WHERE b.order_id = ?`,
      args: [id],
    });
    const budget = allocation.rows[0] as Row | undefined;
    if (!budget || Number(budget.principal_allocated) <= 0) {
      return c.json({
        error: "merchant_purchase_required",
        message: "Record at least one confirmed merchant purchase before starting delivery.",
      }, 409);
    }
    if (Number(budget.awaiting) > 0) {
      return c.json({
        error: "merchant_confirmation_pending",
        message: "A merchant payment is still waiting for the shop to confirm the amount.",
      }, 409);
    }
  }

  try { await assertListPurchasesReadyForDelivery(id); } catch(error) { return c.json({error:"list_purchase_incomplete",message:error instanceof Error?error.message:"Merchant purchases are incomplete."},409); }

  if (order.restaurant_id && !demoFoodRestaurant(String(order.restaurant_id)) && (await hasColumn("orders", "food_seller_status"))) {
    const sellerStatus = String(order.food_seller_status ?? "pending_acceptance");
    if (!["ready", "picked_up"].includes(sellerStatus)) {
      return c.json({
        error: "seller_not_ready",
        message: "The restaurant must accept, prepare, and mark this order ready before delivery can begin.",
      }, 409);
    }
    if (!order.food_pickup_seller_confirmed_at || !order.food_pickup_rider_confirmed_at) {
      return c.json({
        error: "pickup_custody_required",
        message: "Both the restaurant and the rider must independently confirm pickup before delivery can begin.",
      }, 409);
    }
  }

  if (order.type === "parcel" && !order.is_ride && (await hasColumn("orders", "parcel_pickup_confirmed_at"))) {
    if ((await getRelaySettings()).requireParcelPickupCode && order.parcel_pickup_code && !order.parcel_pickup_confirmed_at) {
      return c.json({
        error: "pickup_custody_required",
        message: "Confirm physical pickup with the sender's code before starting delivery.",
      }, 409);
    }
  }

  const pin = (order.pin_code as string | null) ?? newPin();
  const departed = await db.execute({
    sql: `UPDATE orders SET stage = 'Deliver', eta_minutes = ?, pin_code = ?, rider_departed_at = ?, updated_at = datetime('now') WHERE id = ? AND rider_id = ? AND stage = ? AND (type != 'shopping' OR (NOT EXISTS (SELECT 1 FROM substitutions WHERE order_id=orders.id AND status='pending') AND NOT EXISTS (SELECT 1 FROM fee_proposals WHERE order_id=orders.id AND status='pending'))) ${pickupGate ? "AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.delivery_bundle_id=orders.delivery_bundle_id AND o.stage!='Cancelled' AND (NOT EXISTS (SELECT 1 FROM bundle_pickup_confirmations p WHERE p.order_id=o.id AND p.rider_id=o.rider_id AND p.valid=1) OR EXISTS (SELECT 1 FROM bundle_custody_returns cr WHERE cr.order_id=o.id AND cr.status='requested') OR EXISTS (SELECT 1 FROM bundle_delivery_issues bi WHERE bi.order_id=o.id AND bi.status!='resolved') OR EXISTS (SELECT 1 FROM substitutions s WHERE s.order_id=o.id AND s.status='pending') OR EXISTS (SELECT 1 FROM fee_proposals f WHERE f.order_id=o.id AND f.status='pending')))" : ""}`,
    args: [parsed.data.etaMinutes ?? order.eta_minutes ?? (await getDeliverySettings()).deliveryDefaultEtaMinutes, pin, new Date().toISOString(), id, user.sub, String(order.stage)] as InArgs,
  });
  if (!departed.rowsAffected) return c.json({ error: "invalid_stage", message: "This journey has changed. Refresh the order." }, 409);
  if (order.type === "parcel" && !order.is_ride && (await hasColumn("orders", "parcel_custody_state"))) {
    await db.execute({ sql: "UPDATE orders SET parcel_custody_state = 'with_rider' WHERE id = ?", args: [id] }).catch(() => {});
  }
  await logEvent(id, "Deliver", "Rider en route", user.sub);

  return c.json({ order: await getOrder(id) });
});

/** The rider's own "I've arrived" tap — a distinct signal from starting
 * delivery, so the customer gets a fresh notification right when it
 * matters instead of just once, back when the rider set off. */
orderRoutes.post("/orders/:id/arrived", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.stage !== "Deliver") {
    return c.json({ error: "invalid_stage", message: `Cannot mark arrived from stage ${order.stage}` }, 409);
  }
  const { assertCarpoolOrderStageAllowed } = await import("../car/carpool.js");
  const carpoolArrivedCheck = await assertCarpoolOrderStageAllowed(order, "arrived");
  if (!carpoolArrivedCheck.ok) return c.json({ error: carpoolArrivedCheck.error, message: carpoolArrivedCheck.message }, carpoolArrivedCheck.status);
  if (await relayBlocksFinalSteps(id)) {
    return c.json({ error: "relay_leg_pending", message: "This parcel is being relayed. The last rider marks arrival after collecting it from the matatu." }, 409);
  }

  const arrived = await db.execute({
    sql: "UPDATE orders SET stage = 'Arrived', rider_arrived_at = ?, waiting_closed_at = NULL, updated_at = datetime('now') WHERE id = ? AND rider_id = ? AND stage = 'Deliver'",
    args: [new Date().toISOString(), id, user.sub],
  });
  if (!arrived.rowsAffected) return c.json({ error: "invalid_stage", message: "This journey has changed. Refresh the order." }, 409);
  await logEvent(id, "Arrived", "Rider arrived", user.sub);

  if (order.customer_id && (await getAttentionSettings()).arrivalEnabled) {
    background(
      c,
      notifyUser(order.customer_id as string, {
        title: order.is_ride ? "Your rider is here" : "Your rider has arrived",
        body: order.is_ride
          ? `${user.name || "Your rider"} is here to pick you up.`
          : `${user.name || "Your rider"} is here with your ${order.type === "parcel" ? "parcel" : "order"}.`,
        url: `/orders/${id}`,
        tag: `arrival-${id}`,
      }),
    );
  }

  return c.json({ order: await getOrder(id) });
});

/** A ride's second leg: the rider confirms the passenger is aboard and
 * they're now heading to the destination. Goods parcels and shopping
 * orders skip straight from Arrived to Handover — only a ride has someone
 * physically waiting to be collected before the trip itself begins. */
orderRoutes.post("/orders/:id/picked-up", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (!order.is_ride) {
    return c.json({ error: "not_a_ride", message: "Only ride orders have a pickup confirmation step" }, 409);
  }
  if (order.stage !== "Arrived") {
    return c.json({ error: "invalid_stage", message: `Cannot confirm pickup from stage ${order.stage}` }, 409);
  }
  if (await isVipContract(id, String(order.environment))) {
    const { pin } = await c.req.json<{ pin?: string }>().catch(() => ({ pin: undefined }));
    if (!order.pin_code || pin !== order.pin_code) {
      return c.json({ error: "pin_mismatch", message: "Enter the passenger’s pickup code before starting the trip." }, 409);
    }
  }
  const { assertCarpoolOrderStageAllowed, onCarpoolOrderStageChanged } = await import("../car/carpool.js");
  const carpoolPickupCheck = await assertCarpoolOrderStageAllowed(order, "picked_up");
  if (!carpoolPickupCheck.ok) return c.json({ error: carpoolPickupCheck.error, message: carpoolPickupCheck.message }, carpoolPickupCheck.status);

  if (!await finishWaiting(order, "PickedUp", user.sub)) return c.json({ error: "invalid_stage" }, 409);
  await onCarpoolOrderStageChanged(id, "PickedUp");
  await logEvent(id, "PickedUp", "Passenger picked up, heading to destination", user.sub);

  if (order.customer_id) {
    background(
      c,
      notifyUser(order.customer_id as string, {
        title: "You're on your way",
        body: `${user.name || "Your rider"} has picked you up and is heading to your destination.`,
        url: `/orders/${id}`,
        tag: `order-${id}`,
      }),
    );
  }

  return c.json({ order: await getOrder(id) });
});

const handoverSchema = z.object({ pin: z.string().length(4), confirmChauffeurService: z.boolean().optional() });

orderRoutes.post("/orders/:id/chauffeur-completion", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertRider(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  const hire = await retainedHire(id, String(order.environment));
  if (hire?.driverConfirmedAt) return c.json({ hire });
  if (order.stage !== "PickedUp" || !hire?.startedAt || hire.remainingSeconds > 0) {
    return c.json({ error: "chauffeur_service_incomplete", message: "Wait until the agreed service period ends before confirming delivery." }, 409);
  }
  await recordChauffeurEvent(order, user.sub, "finish");
  const current = await retainedHire(id, String(order.environment));
  if (!current?.driverConfirmedAt) return c.json({ error: "chauffeur_service_changed" }, 409);
  return c.json({ hire: current });
});

orderRoutes.post("/orders/:id/handover", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
    assertCustomer(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  // Passenger rides must be picked up before handover — never allow completing from en-route (Deliver) or Arrived.
  const allowedStages = order.is_ride
    ? ["PickedUp", "Handover", "Settle"]
    : ["Deliver", "Arrived", "PickedUp", "Handover", "Settle"];
  if (!allowedStages.includes(order.stage as string)) {
    return c.json({ error: "invalid_stage", message: order.is_ride ? "The rider must arrive and pick you up before completing the ride." : `Cannot hand over from stage ${order.stage}` }, 409);
  }
  const { assertCarpoolOrderStageAllowed } = await import("../car/carpool.js");
  const carpoolHandoverCheck = await assertCarpoolOrderStageAllowed(order, "handover");
  if (!carpoolHandoverCheck.ok) return c.json({ error: carpoolHandoverCheck.error, message: carpoolHandoverCheck.message }, carpoolHandoverCheck.status);
  // Multi-stop rides must complete all agreed intermediate stops before final handover.
  if (order.is_ride && Number(order.stop_count ?? 0) > 0 && !["Handover", "Settle"].includes(String(order.stage))) {
    const stops = await loadStops(id);
    if (stops.some((stop) => stop.status !== "done")) {
      return c.json({ error: "stops_incomplete", message: "Complete all agreed stops before ending the ride." }, 409);
    }
  }

  if (order.type === "parcel" && await import("../work/laundry-orders.js").then((m) => m.isLaundryPickupOrder(String(id)))) {
    return c.json({ error: "laundry_provider_confirms", message: "The laundry confirms this drop-off in their Work app." }, 409);
  }

  const parsed = handoverSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  if (parsed.data.pin !== order.pin_code) {
    return c.json({ error: "pin_mismatch" }, 400);
  }
  if (order.is_ride && order.stage === "Handover" && !parsed.data.confirmChauffeurService) {
    const legacy = await retainedHire(id, String(order.environment));
    if (legacy && !legacy.startedAt) {
      const recovered = await db.execute({
        sql: `UPDATE orders SET stage='PickedUp', updated_at=datetime('now')
              WHERE id=? AND stage='Handover' AND rider_id IS NOT NULL AND environment=? AND customer_id=?
              AND EXISTS (SELECT 1 FROM payments WHERE order_id=orders.id AND type='collection' AND status='successful')
              AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id=orders.id AND type IN ('refund','disbursement') AND status IN ('pending','unknown','successful'))`,
        args: [id, String(order.environment), user.sub],
      });
      if (!recovered.rowsAffected) return c.json({ error: "vip_recovery_required", message: "Peebee support must reconcile this existing booking before service resumes." }, 409);
      order.stage = "PickedUp";
    }
  }
  if (order.is_ride && order.stage === "PickedUp") {
    const hire = await retainedHire(id, String(order.environment));
    if (hire && !parsed.data.confirmChauffeurService) {
      if (!hire.startedAt) await recordChauffeurEvent(order, user.sub, "start");
      const current = await retainedHire(id, String(order.environment));
      if (!current?.startedAt) return c.json({ error: "chauffeur_start_unavailable", message: "Retained service requires a confirmed payment and an active chauffeur." }, 409);
      return c.json({ order: await getOrder(id), hire: current });
    }
    if (hire && (!hire.driverConfirmedAt || hire.remainingSeconds > 0)) {
      return c.json({ error: "chauffeur_service_incomplete", message: "The chauffeur must confirm delivery after the retained service period ends." }, 409);
    }
  }
  if (["Handover","Settle"].includes(String(order.stage))) {
    await releaseListPurchases(id,user.sub);
    if (order.type === "parcel") await import("../work/laundry-jobs.js").then((m) => m.onLaundryLegHandover(String(id))).catch((err) => console.error("[laundry] delivery handover hook failed:", err));
    return c.json({order:await getOrder(id)});
  }
  if (await relayBlocksFinalSteps(id)) {
    return c.json({ error: "relay_leg_pending", message: "Your parcel hasn't reached the last rider yet." }, 409);
  }

  if (!await finishWaiting(order, "Handover", user.sub)) return c.json({ error: "invalid_stage" }, 409);
  await logEvent(id, "Handover", "PIN confirmed, handover complete", user.sub);
  await releaseListPurchases(id,user.sub);
  // A laundry's return leg: the customer has their clean laundry, so the laundry job completes and its escrow is released.
  if (order.type === "parcel") await import("../work/laundry-jobs.js").then((m) => m.onLaundryLegHandover(String(id))).catch((err) => console.error("[laundry] delivery handover hook failed:", err));

  return c.json({ order: await getOrder(id) });
});

/** Customer acknowledgement only: never marks a collection successful or settles the rider's funds. */
orderRoutes.post("/orders/:id/cash-paid", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (user.role !== "customer" || order.customer_id !== user.sub) return c.json({ error: "forbidden" }, 403);
  if (!order.is_ride || order.payment_rail !== "float") return c.json({ error: "not_cash_ride" }, 409);
  if (!["Handover", "Settle"].includes(String(order.stage))) return c.json({ error: "invalid_stage", message: "Confirm arrival before acknowledging cash payment." }, 409);
  if (order.stage === "Settle") return c.json({ ok: true });
  const result = await db.execute({
    sql: "INSERT OR IGNORE INTO order_events (id,order_id,stage,note,actor_id) SELECT ?,id,'Handover',?,? FROM orders WHERE id=? AND customer_id=? AND stage='Handover' AND payment_rail='float' AND is_ride=1",
    args: [cashPaidEventId(id), CASH_PAID_NOTE, user.sub, id, user.sub],
  });
  if (result.rowsAffected > 0 && order.rider_id) background(c, notifyUser(String(order.rider_id), {
    title: "Customer reports cash paid", body: "Please confirm the cash you received and complete the ride.", url: `/jobs/${id}`, tag: `cash-paid-${id}`,
  }));
  return c.json({ ok: true });
});

// Settling is the rider's own confirmation that the job is done — the
// customer already gave theirs by entering the handover PIN. Requiring both
// before any money moves is the whole point of escrow: nothing releases
// from it until each side has confirmed. Escrow proceeds are credited to
// the rider's in-app wallet here rather than wired out immediately; they
// withdraw to mobile money separately, whenever they want. Cash-rail jobs
// have nothing to release — the rider already holds the cash — so this
// just closes the job out.
orderRoutes.post("/orders/:id/settle", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    await assertOrderEnvironment(order);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  const adminCanSettle = user.role === "admin" && hasPermission(isAdminRole(user.adminRole) ? user.adminRole : null, "payments.manage");
  if (order.rider_id !== user.sub && !adminCanSettle) {
    return c.json({ error: "forbidden", message: "Only the assigned rider or authorized Finance admin can settle this order" }, 403);
  }
  if (order.stage === "Settle") return c.json({ order });
  const verifiedVip = Boolean(order.is_ride) && await isVipContract(id, String(order.environment));
  if (order.is_ride) {
    const hire = await retainedHire(id, String(order.environment));
    if (hire && (!hire.driverConfirmedAt || hire.remainingSeconds > 0)) {
      return c.json({ error: "chauffeur_service_incomplete", message: "Retained chauffeur service must be verified before settlement. Contact support for a booking that needs a correction." }, 409);
    }
  }
  if (order.stage !== "Handover") {
    return c.json({ error: "invalid_stage", message: `Cannot settle from stage ${order.stage}` }, 409);
  }
  const { assertCarpoolOrderStageAllowed, onCarpoolOrderStageChanged } = await import("../car/carpool.js");
  const carpoolSettleCheck = await assertCarpoolOrderStageAllowed(order, "settle");
  if (!carpoolSettleCheck.ok) return c.json({ error: carpoolSettleCheck.error, message: carpoolSettleCheck.message }, carpoolSettleCheck.status);

  if (isConcierge(order) && order.funds_model !== "merchant_allocations_v1") {
    const funding = await shoppingFunding(order);
    const pending = await db.execute({ sql: "SELECT 1 FROM substitutions WHERE order_id=? AND status='pending' UNION ALL SELECT 1 FROM fee_proposals WHERE order_id=? AND status='pending' LIMIT 1", args: [id,id] });
    if (pending.rows.length) return c.json({ error: "approval_required", message: "Resolve the pending item and price changes before settling." }, 409);
    const total = orderTotal(order);
    if (order.payment_rail === "escrow" && (funding.pending || funding.collected <= 0 || funding.refunded > 0 || total > funding.budget)) return c.json({ error: "shopping_budget", message: "The agreed total is not fully funded. Ask the rider to propose a total within the paid budget, approve it, then settle again. No money has been released." }, 409);
    const extra = await extraCommissionFor(order, order.payment_rail === "float" ? total - funding.discount : total);
    let serviceFee = Number(funding.fees?.service_fee ?? 0), processingFeeCustomer = Number(funding.fees?.processing_fee_customer ?? 0);
    let payout: number, refund = 0, commission: number;
    if (order.payment_rail === "escrow") {
      const used = Math.max(0, total - funding.discount + funding.surcharge);
      refund = funding.collected - used;
      const fees = funding.fees;
      commission = Number(fees?.delivery_commission ?? 0);
      payout = Math.max(0, used - funding.surcharge - Number(fees?.processing_fee_rider ?? 0) - commission - extra);
    } else {
      // Cash rail uses no external payment gateway, so external gateway processing fees must not be charged.
      const fees = computeCheckoutFees(await getMonetizationSettings(), { baseAmount: total - funding.discount, deliveryFee: Number(order.delivery_fee ?? 0), orderType: "shopping", payingWithWallet: true });
      commission = fees.deliveryCommission;
      serviceFee = fees.serviceFee;
      processingFeeCustomer = 0;
      payout = -(fees.serviceFee + fees.deliveryCommission + extra);
    }
    try {
      const won = await settleLegacyShopping(order, { actorId: user.sub, payout, collected: funding.collected, refund, note: `Order settled once: rider wallet ${formatAmount(payout)}; unused budget returned ${formatAmount(refund)}` });
      if (!won) return c.json({ order: await getOrder(id) });
    } catch (error) {
      if (error instanceof ShoppingConflict) return c.json({ error: "refund_review_required", message: error.message }, 409);
      const fresh = await getOrder(id);
      if (fresh?.stage !== "Handover" || orderTotal(fresh ?? {}) !== total) return c.json({ error: "order_changed", message: "The order changed. Refresh before continuing." }, 409);
      throw error;
    }
    // Optional incentives run only for the winning completion, after the atomic principal/payout/refund.
    try {
      const outcome = await settleOffersForOrder(order, order.payment_rail === "float" ? -payout : commission + extra);
      if (outcome.commissionRelief > 0) await creditActiveWallet("rider", String(order.rider_id), outcome.commissionRelief, order.environment === "sandbox" ? "sandbox" : "live", "Commission excused", id);
      await afterRideSettled(order);
      await recordOrderSplit(order, { collected: order.payment_rail === "float" ? total - funding.discount : funding.collected - refund, legacyCommission: commission, extraCommission: extra, commissionRelief: outcome.commissionRelief, serviceFee, processingFeeCustomer, discount: funding.platformDiscount });
    } catch (error) { console.error("Concierge post-settlement incentives need review", error); }
    return c.json({ order: await getOrder(id) });
  }

  const total = (order.final_total as number | null) ?? (order.estimated_total as number | null) ?? 0;
  const claimStmt: DbStatement = {
    sql: "UPDATE orders SET stage = 'Settle', final_total = ?, updated_at = datetime('now') WHERE id = ? AND stage = 'Handover'",
    args: [total, id],
  };
  let claimedAtomically = false;
  const claimOrderNow = async () => {
    if (claimedAtomically) return true;
    const claim = await db.execute({ sql: claimStmt.sql, args: (claimStmt.args ?? []) as InArgs });
    if (claim.rowsAffected === 0) return false;
    claimedAtomically = true;
    return true;
  };
  const atomicAbortResult = async () => {
    const fresh = await getOrder(id);
    if (fresh?.stage === "Settle") return c.json({ order: fresh });
    return c.json({ error: "invalid_stage", message: `Cannot settle from stage ${fresh?.stage ?? order.stage}` }, 409);
  };

  let released = 0;
  let payout = 0;
  // Where the money went, recorded once the order is settled (Admin → Money flow).
  let splitFacts: SplitFacts | null = null;
  if (order.payment_rail === "escrow" && order.rider_id) {
    // Release only what escrow actually holds, never `final_total`.
    const collectedRes = await db.execute({
      sql: `SELECT COALESCE(SUM(CASE WHEN type='refund' THEN -amount ELSE amount END), 0) as collected FROM payments
            WHERE order_id = ? AND type IN ('collection','refund') AND status = 'successful'`,
      args: [id],
    });
    const protectedFare = order.store_id ? await reservedFare(id) : 0;
    released = Math.max(0, Number((collectedRes.rows[0] as Row)?.collected ?? 0)) + protectedFare;
    if (verifiedVip && !released) {
      const paid = (await db.execute({
        sql: "SELECT 1 FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful' LIMIT 1",
        args: [id],
      })).rows[0];
      if (!paid) return c.json({ error: "vip_funding_unconfirmed", message: "Verify the booking’s collection before settlement." }, 409);
    }

    const feesRes = await db.execute({ sql: "SELECT * FROM order_fees WHERE order_id = ?", args: [id] });
    const feesRow = feesRes.rows[0] as Row | undefined;
    if (order.funds_model === "merchant_allocations_v1") {
      if (!(await claimOrderNow())) return atomicAbortResult();
      if (order.restaurant_id) {
        await releaseFoodMerchantPaymentOnSettlement(id, user.sub);
      }
      const deliveryFee = Number(order.delivery_fee ?? 0) + protectedFare;
      const deliveryCommission = Number(feesRow?.delivery_commission ?? 0);
      const riderProcessing = Number(feesRow?.processing_fee_rider ?? 0);
      payout = Math.max(0, deliveryFee - deliveryCommission - riderProcessing);
      const refunded = await refundUnusedOrderPrincipal(id, user.sub);
      // A relayed store order shares the payout between its riders and the matatu.
      if (await settleRelayPayouts(order, payout, user.sub)) {
        await logEvent(id, "Settle", "Relay payout shared between the riders and the matatu operator", user.sub);
      } else {
        await settleMerchantOrderFinancials({ orderId: id, actorId: user.sub, riderPayout: payout });
      }
      if (refunded > 0) {
        await logEvent(id, "Settle", `${formatAmount(refunded)} unused shopping principal returned to the customer wallet`, user.sub);
      }
    } else {
      payout = feesRow
        ? riderPayout(released, {
            serviceFee: Number(feesRow.service_fee) || 0,
            processingFeeCustomer: Number(feesRow.processing_fee_customer) || 0,
            processingFeeRider: Number(feesRow.processing_fee_rider) || 0,
            deliveryCommission: Number(feesRow.delivery_commission) || 0,
            totalSurcharge: (Number(feesRow.service_fee) || 0) + (Number(feesRow.processing_fee_customer) || 0),
          })
        : released;

      const isRelay = (await hasTable("order_relay_legs"))
        && (await db.execute({ sql: "SELECT 1 FROM order_relay_legs WHERE order_id = ? LIMIT 1", args: [id] })).rows.length > 0;
      const car = !isRelay && (await isCarOrder(id));
      try {
        if (isRelay) {
          if (!(await claimOrderNow())) return atomicAbortResult();
          if (await settleRelayPayouts(order, payout, user.sub)) {
            await logEvent(id, "Settle", "Relay payout shared between the riders and the matatu operator", user.sub);
          }
        } else if (car && (payout > 0 || verifiedVip)) {
          const settledNow = await settleCarBooking(order, payout, user.sub, [claimStmt, requireChangedRow]);
          if (settledNow) {
            claimedAtomically = true;
            await onCarpoolOrderStageChanged(id, "Settle");
          } else if (!(await claimOrderNow())) return atomicAbortResult();
        } else {
          const balanceColumn = order.environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
          const credit: DbStatement = {
            sql: `UPDATE riders SET ${balanceColumn} = ${balanceColumn} + ?, updated_at = datetime('now') WHERE user_id = ?`,
            args: [payout, order.rider_id as string],
          };
          if (protectedFare) {
            await releaseLegacyReserve(order, protectedFare, [claimStmt, requireChangedRow, ...(payout > 0 ? [credit, requireChangedRow] : [])]);
            claimedAtomically = true;
          } else {
            await executeBatch([claimStmt, requireChangedRow, ...(payout > 0 ? [credit, requireChangedRow] : [])]);
            claimedAtomically = true;
          }
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error ?? "");
        if (msg.includes("abort_atomic_write") || msg.includes("bad JSON path")) {
          return atomicAbortResult();
        }
        throw error;
      }
    }
    // Customer offers on this ride: the rider is compensated into their discount wallet, the new-rider commission holiday and
    // the discount wallet excuse part of Peebee's commission, and cashback goes back to the customer. Never blocks settlement.
    {
      const car = await isCarOrder(id);
      const commission = car
        ? Number(((await db.execute({ sql: "SELECT platform_amount FROM car_bookings WHERE order_id = ?", args: [id] })).rows[0] as Row | undefined)?.platform_amount ?? 0)
        : Number(feesRow?.delivery_commission ?? 0);
      // Commission the admin set under Money flow, on top of the above (none by default).
      const extraCommission = await extraCommissionFor(order, total);
      if (extraCommission > 0) {
        await takeExtraCommission(order, extraCommission, car);
        payout = Math.max(0, payout - extraCommission);
      }
      const offerOutcome = await settleOffersForOrder(order, commission + extraCommission);
      splitFacts = {
        collected: released, legacyCommission: commission, extraCommission, commissionRelief: offerOutcome.commissionRelief,
        serviceFee: Number(feesRow?.service_fee ?? 0), processingFeeCustomer: Number(feesRow?.processing_fee_customer ?? 0),
        discount: await platformDiscountOf(id),
      };
      if (offerOutcome.commissionRelief > 0) {
        await creditActiveWallet(car ? "driver" : "rider", order.rider_id as string, offerOutcome.commissionRelief, order.environment === "sandbox" ? "sandbox" : "live", "Commission excused", id);
        payout += offerOutcome.commissionRelief;
      }
      if (offerOutcome.notes.length > 0) await logEvent(id, "Settle", `Offers: ${offerOutcome.notes.join("; ")}`, user.sub);
    }
    if (released < total) {
      await logEvent(
        id,
        "Settle",
        `Shortfall — ${formatAmount(total - released)} of the agreed total was never collected into escrow and was not paid out`,
        user.sub,
      );
    }
    if (feesRow && payout < released) {
      await logEvent(
        id,
        "Settle",
        `Platform fees withheld — ${formatAmount(released - payout)} of ${formatAmount(released)} collected (commission/processing/service fees)`,
        user.sub,
      );
    }
  }

  // Cash rail: the customer already handed the rider the full amount in
  // person, platform cut included — so that cut comes straight back out of
  // the rider's own wallet balance here, the same balance their escrow
  // payouts land in. Deliberately allowed to go negative (unlike a normal
  // withdrawal, which respects the admin-set reserve floor): this isn't
  // the rider spending their own money, it's Peebee collecting what it's
  // owed, and it eats into the reserve before anything else would. A
  // negative balance then nets against their very next payout automatically
  // — no separate "debt" to track or pay off, and POST /wallet/withdraw's
  // existing `balance <= 0` check already blocks withdrawing while in the
  // red, so there's nothing extra to enforce either. Computed fresh here
  // against the FINAL settled total (not locked in at Fund time the way
  // escrow's is) since cash changes hands only once, at the very end.
  let cashOwed = 0;
  if (order.payment_rail === "float" && order.rider_id) {
    const monetizationSettings = await getMonetizationSettings();
    // The customer paid cash less any offer, so the fees are worked out on what was actually handed over.
    const cashDiscount = await db
      .execute({ sql: "SELECT COALESCE(SUM(discount), 0) AS d FROM offer_redemptions WHERE order_id = ? AND status IN ('pending', 'applied')", args: [id] })
      .then((r) => Number((r.rows[0] as Row).d))
      .catch(() => 0);
    // Cash rail uses no external payment gateway, so external gateway processing fees must not be charged.
    const fees = computeCheckoutFees(monetizationSettings, {
      baseAmount: Math.max(0, total - cashDiscount),
      deliveryFee: (order.delivery_fee as number | null) ?? 0,
      orderType: order.type as "parcel" | "shopping",
      payingWithWallet: true,
    });
    cashOwed = fees.serviceFee + fees.deliveryCommission;
    const cashExtra = await extraCommissionFor(order, Math.max(0, total - cashDiscount));
    cashOwed += cashExtra;
    const balanceColumn = order.environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
    try {
      const cashDebit: DbStatement[] = cashOwed > 0
        ? [{ sql: `UPDATE riders SET ${balanceColumn} = ${balanceColumn} - ?, updated_at = datetime('now') WHERE user_id = ?`, args: [cashOwed, order.rider_id as string] }]
        : [];
      await executeBatch([claimStmt, requireChangedRow, ...cashDebit]);
      claimedAtomically = true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error ?? "");
      if (msg.includes("abort_atomic_write") || msg.includes("bad JSON path")) return atomicAbortResult();
      throw error;
    }
    const cashOutcome = await settleOffersForOrder(order, cashOwed);
    if (cashOutcome.commissionRelief > 0) {
      await creditActiveWallet("rider", String(order.rider_id), cashOutcome.commissionRelief, order.environment === "sandbox" ? "sandbox" : "live", "Commission excused", id).catch(() => {});
      cashOwed = Math.max(0, cashOwed - cashOutcome.commissionRelief);
    }
    splitFacts = {
      collected: Math.max(0, total - cashDiscount), legacyCommission: fees.deliveryCommission, extraCommission: cashExtra, commissionRelief: cashOutcome.commissionRelief,
      serviceFee: fees.serviceFee, processingFeeCustomer: 0, discount: await platformDiscountOf(id),
    };
    if (cashOutcome.notes.length > 0) await logEvent(id, "Settle", `Offers: ${cashOutcome.notes.join("; ")}`, user.sub);

    if (cashOwed > 0) {
      await notifyUser(order.rider_id as string, {
        title: "Platform fee deducted from a cash order",
        body: `${formatAmount(cashOwed)} from this delivery came out of your wallet — check your balance.`,
        tag: `cash-fee-${id}`,
        url: "/wallet",
      }).catch(() => {});
    }
  }
  if (!claimedAtomically && !(await claimOrderNow())) return atomicAbortResult();

  // Stage was already atomically flipped from Handover -> Settle above before moving funds.
  // Rider incentives this ride earns, and the reward for whoever invited this customer (ride counts now include this ride).
  await afterRideSettled(order);
  if (splitFacts) await recordOrderSplit(order, splitFacts);
  // Store loyalty cashback waiting on this delivery is credited now (admin option `loyalty_credit_trigger`).
  await settleLoyalty(id).catch((err) => console.error("loyalty settle failed", err));
  await db.execute({
    sql: "UPDATE lists SET status = 'delivered', updated_at = datetime('now') WHERE id = ?",
    args: [order.list_id as string],
  });
  await logEvent(
    id,
    "Settle",
    order.payment_rail === "escrow"
      ? `Order settled — ${formatAmount(payout)} released to rider wallet`
      : cashOwed > 0
        ? `Order settled — rider collected cash, owes ${formatAmount(cashOwed)} platform fee`
        : "Order settled",
    user.sub,
  );

  return c.json({ order: await getOrder(id) });
});

// ---------------------------------------------------------------------------
// Rating — customer rates the rider once an order is delivered
// ---------------------------------------------------------------------------

const rateSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).optional(),
  recommended: z.boolean().optional().default(false),
});

orderRoutes.post("/orders/:id/rate", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  try {
    assertCustomer(order, user.sub);
  } catch (e) {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  if (order.stage !== "Settle") {
    return c.json({ error: "invalid_stage", message: "Can only rate a delivered order" }, 409);
  }
  if (!order.rider_id) {
    return c.json({ error: "no_rider" }, 409);
  }

  const parsed = rateSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const existing = await db.execute({ sql: "SELECT id FROM order_ratings WHERE order_id = ?", args: [id] });
  if (existing.rows.length > 0) {
    return c.json({ error: "already_rated" }, 409);
  }

  await db.execute({
    sql: `INSERT INTO order_ratings (id, order_id, customer_id, rider_id, rating, comment, recommended) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [
      newId("rat"),
      id,
      user.sub,
      order.rider_id as string,
      parsed.data.rating,
      parsed.data.comment ?? null,
      parsed.data.recommended ? 1 : 0,
    ],
  });
  await db.execute({
    sql: `UPDATE riders SET rating = (SELECT AVG(rating) FROM order_ratings WHERE rider_id = ?), updated_at = datetime('now') WHERE user_id = ?`,
    args: [order.rider_id as string, order.rider_id as string],
  });

  return c.json({
    ok: true,
    rating: parsed.data.rating,
    comment: parsed.data.comment ?? null,
    recommended: parsed.data.recommended,
  });
});

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

/**
 * The full conversation with this order's rider, not just this one order's
 * slice of it — a customer and rider who've shared several orders see one
 * continued thread, the way the messaging in any app they'd recognize
 * works. Falls back to just this order's own (likely empty) messages when
 * there's no rider assigned yet to pair with.
 */
/**
 * Loads a thread's full message history and, as a side effect, marks
 * anything the other party sent as delivered — the app's stand-in for "this
 * reached the recipient's device," since fetching the thread is the closest
 * signal available. Combined with `read` (derived from chat_reads, set when
 * the recipient's client calls POST .../chat/read), that's the full
 * sent → delivered → read progression the tick UI renders.
 *
 * Only meaningful when the viewer is actually one of the two participants —
 * an admin browsing a thread doesn't move anyone's delivery/read state.
 */
/** Every non-call message can quote an earlier one (reply_to_id) — joined
 * in here so the client always has the quoted preview without a second
 * round trip, and so a since-deleted original still shows correctly
 * ("This message was deleted" rather than a broken/missing quote). */
const THREAD_SELECT = `
  SELECT cm.*,
         reply.body AS reply_to_body, reply.type AS reply_to_type,
         reply.sender_role AS reply_to_sender_role, reply.deleted_at AS reply_to_deleted_at
  FROM chat_messages cm
  LEFT JOIN chat_messages reply ON reply.id = cm.reply_to_id
`;

async function loadThreadMessages(customerId: string, riderId: string | null, viewerId: string): Promise<Row[]> {
  // hidden_for_customer/hidden_for_rider is "delete for me" — filtered per
  // viewer here rather than at read time elsewhere, since this is the one
  // place both branches (with/without a matched rider) funnel through.
  const res = riderId
    ? await db.execute({
        sql: `${THREAD_SELECT} WHERE cm.customer_id = ? AND cm.rider_id = ?
              AND NOT (cm.hidden_for_customer = 1 AND ? = cm.customer_id)
              AND NOT (cm.hidden_for_rider = 1 AND ? = cm.rider_id)
              ORDER BY cm.created_at ASC`,
        args: [customerId, riderId, viewerId, viewerId],
      })
    : await db.execute({
        sql: `${THREAD_SELECT} WHERE cm.customer_id = ? AND cm.rider_id IS NULL
              AND NOT (cm.hidden_for_customer = 1 AND ? = cm.customer_id)
              ORDER BY cm.created_at ASC`,
        args: [customerId, viewerId],
      });
  const messages = res.rows as Row[];

  if (viewerId !== customerId && viewerId !== riderId) {
    return messages.map((m) => ({ ...m, read: false }));
  }

  const now = sqliteNow();
  const undeliveredIds = messages
    .filter((m) => m.sender_id !== viewerId && !m.delivered_at)
    .map((m) => m.id as string);
  if (undeliveredIds.length > 0) {
    const placeholders = undeliveredIds.map(() => "?").join(",");
    await db.execute({
      sql: `UPDATE chat_messages SET delivered_at = ? WHERE id IN (${placeholders})`,
      args: [now, ...undeliveredIds],
    });
  }
  const undelivered = new Set(undeliveredIds);

  const counterpartId = viewerId === customerId ? riderId : customerId;
  let counterpartReadAt: string | null = null;
  if (counterpartId) {
    const readRes = await db.execute({
      sql: "SELECT last_read_at FROM chat_reads WHERE user_id = ? AND counterpart_id = ?",
      args: [counterpartId, viewerId],
    });
    counterpartReadAt = (readRes.rows[0]?.last_read_at as string | undefined) ?? null;
  }

  return messages.map((m) => ({
    ...m,
    delivered_at: undelivered.has(m.id as string) ? now : m.delivered_at,
    read: m.sender_id === viewerId && !!counterpartReadAt && (m.created_at as string) <= (counterpartReadAt as string),
  }));
}

orderRoutes.get("/orders/:id/chat", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub && order.rider_id !== user.sub && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) {
    return c.json({ error: "not_found" }, 404);
  }

  // Order progress (stage changes, fee proposals — anything already
  // written to order_events by touchOrder/logEvent) and the order's own
  // items, so the chat screen can show both a WhatsApp-style inline
  // timeline and an expandable order-summary card without a second round
  // trip. See apps/customer/components/OrderChat.tsx.
  const [eventsRes, itemsRes] = await Promise.all([
    db.execute({ sql: "SELECT * FROM order_events WHERE order_id = ? ORDER BY created_at ASC", args: [id] }),
    db.execute({ sql: "SELECT * FROM list_items WHERE list_id = ?", args: [order.list_id as string] }),
  ]);
  const shared = { order: redactOrder(order, user), events: eventsRes.rows, items: itemsRes.rows };

  if (!order.rider_id) {
    const res = await db.execute({
      sql: `${THREAD_SELECT} WHERE cm.order_id = ? AND NOT (cm.hidden_for_customer = 1 AND ? = cm.customer_id)
            ORDER BY cm.created_at ASC`,
      args: [id, user.sub],
    });
    return c.json({ messages: (res.rows as Row[]).map((m) => ({ ...m, read: false })), ...shared });
  }
  const messages = await loadThreadMessages(order.customer_id as string, order.rider_id as string, user.sub);
  return c.json({ messages, ...shared });
});

const chatSchema = z.object({ body: z.string().min(1).max(2000), replyToId: z.string().optional() });
const MAX_CHAT_IMAGE_BYTES = 6 * 1024 * 1024;
const ALLOWED_CHAT_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

/** A reply must quote a message from this exact thread — otherwise a
 * forged replyToId could leak a snippet of an unrelated conversation via
 * the quoted-preview join in THREAD_SELECT. Returns null (silently
 * dropping the quote) rather than erroring, so a stale/deleted quote
 * target doesn't block sending the new message itself. */
async function resolveReplyToId(rawReplyToId: unknown, order: Row): Promise<string | null> {
  if (typeof rawReplyToId !== "string" || !rawReplyToId) return null;
  const customerId = order.customer_id as string;
  const riderId = (order.rider_id as string | null) ?? null;
  const res = await db.execute({
    sql: `SELECT id FROM chat_messages WHERE id = ? AND customer_id = ?
          AND (rider_id = ? OR (rider_id IS NULL AND ? IS NULL))`,
    args: [rawReplyToId, customerId, riderId, riderId],
  });
  return res.rows[0] ? rawReplyToId : null;
}

/** Every photo or voice message is up to 6-10MB kept in R2 indefinitely, and
 * nothing deletes it — so an ordinary signed-in account can run up storage
 * at will. Both ceilings are well past what a real conversation uses in an
 * hour; they exist to stop a script, not a chatty customer. */
const CHAT_MEDIA_PER_HOUR = 40;
const CHAT_MESSAGES_PER_HOUR = 400;

/**
 * Text messages arrive as JSON; a photo or voice note arrives as multipart
 * form data instead (field `type`: "image" | "voice", field `file`) —
 * chosen by content-type so both share this one endpoint the way
 * apps/customer/components/OrderChat.tsx already expects.
 */
orderRoutes.post("/orders/:id/chat", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub && order.rider_id !== user.sub && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) {
    return c.json({ error: "not_found" }, 404);
  }

  const overall = await consume(`chat:${user.sub}`, CHAT_MESSAGES_PER_HOUR, 60 * 60);
  if (!overall.allowed) {
    return tooManyRequests(c, overall, "You're sending messages too quickly. Please try again shortly.");
  }

  if ((c.req.header("content-type") ?? "").includes("multipart/form-data")) {
    const mediaQuota = await consume(`chat-media:${user.sub}`, CHAT_MEDIA_PER_HOUR, 60 * 60);
    if (!mediaQuota.allowed) {
      return tooManyRequests(c, mediaQuota, "You've sent a lot of attachments — please try again later.");
    }

    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    const type = form?.get("type");
    if (!(file instanceof File) || (type !== "image" && type !== "voice")) {
      return c.json({ error: "invalid_body" }, 400);
    }
    const allowed = type === "image" ? ALLOWED_CHAT_IMAGE_MIME : ALLOWED_VOICE_NOTE_MIME;
    const maxBytes = type === "image" ? MAX_CHAT_IMAGE_BYTES : MAX_VOICE_NOTE_BYTES;
    if (!allowed.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type" }, 400);
    if (file.size > maxBytes) return c.json({ error: "file_too_large" }, 400);
    const replyToId = await resolveReplyToId(form?.get("replyToId"), order);

    const messageId = newId("msg");
    const ext = extensionForMime(file.type, type === "image" ? "jpg" : "webm");
    const key = `orders/${id}/chat/${messageId}.${ext}`;
    const bucket = getR2Bucket();
    await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });

    await db.execute({
      sql: `INSERT INTO chat_messages (id, order_id, sender_id, sender_role, body, type, media_key, customer_id, rider_id, reply_to_id)
            VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?)`,
      args: [
        messageId,
        id,
        user.sub,
        user.role,
        type,
        key,
        order.customer_id as string,
        order.rider_id as string | null,
        replyToId,
      ],
    });
    for (const recipientId of chatRecipientIds(order, user.sub, user.role)) {
      background(
        c,
        notifyUser(recipientId, {
          title: user.name || "New message",
          body: chatPreview(type, null),
          url: `/chat/${user.sub}`,
          tag: `chat-${order.customer_id}-${order.rider_id}`,
        }),
      );
    }
    return c.json({ id: messageId }, 201);
  }

  const parsed = chatSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const replyToId = await resolveReplyToId(parsed.data.replyToId, order);

  const messageId = newId("msg");
  await db.execute({
    sql: `INSERT INTO chat_messages (id, order_id, sender_id, sender_role, body, type, customer_id, rider_id, reply_to_id)
          VALUES (?, ?, ?, ?, ?, 'text', ?, ?, ?)`,
    args: [
      messageId,
      id,
      user.sub,
      user.role,
      parsed.data.body,
      order.customer_id as string,
      order.rider_id as string | null,
      replyToId,
    ],
  });
  for (const recipientId of chatRecipientIds(order, user.sub, user.role)) {
    background(
      c,
      notifyUser(recipientId, {
        title: user.name || "New message",
        body: chatPreview("text", parsed.data.body),
        url: `/chat/${user.sub}`,
        tag: `chat-${order.customer_id}-${order.rider_id}`,
      }),
    );
  }
  return c.json({ id: messageId }, 201);
});

/** Advances the caller's read pointer for this order's conversation to now
 * — clears the unread badge for whichever counterpart they share it with. */
orderRoutes.post("/orders/:id/chat/read", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const order = await getOrder(id);
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub && order.rider_id !== user.sub && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }
  if (user.role !== "admin" && order.environment !== (await getPlatformEnvironment())) {
    return c.json({ error: "not_found" }, 404);
  }

  const counterpartId = user.sub === order.customer_id ? (order.rider_id as string | null) : (order.customer_id as string);
  if (!counterpartId) return c.json({ ok: true });

  await db.execute({
    sql: `INSERT INTO chat_reads (user_id, counterpart_id, last_read_at) VALUES (?, ?, datetime('now'))
          ON CONFLICT(user_id, counterpart_id) DO UPDATE SET last_read_at = excluded.last_read_at`,
    args: [user.sub, counterpartId],
  });
  return c.json({ ok: true });
});

const deleteChatSchema = z.object({ scope: z.enum(["me", "everyone"]) });

/**
 * Two WhatsApp-style scopes: "me" only hides the message from the caller's
 * own view (hidden_for_customer/hidden_for_rider — see loadThreadMessages),
 * "everyone" actually clears the content for both sides and is restricted
 * to the message's own sender. Not order-scoped in the URL — same reasoning
 * as GET /chat/media/:messageId below, a message's own denormalized
 * customer_id/rider_id is what determines access, not whichever order
 * happens to be open right now.
 */
orderRoutes.post("/chat/:messageId/delete", async (c) => {
  const messageId = c.req.param("messageId") as string;
  const user = c.get("user");
  const parsed = deleteChatSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const res = await db.execute({ sql: "SELECT * FROM chat_messages WHERE id = ?", args: [messageId] });
  const message = res.rows[0] as Row | undefined;
  if (!message) return c.json({ error: "not_found" }, 404);
  if (message.type === "call") return c.json({ error: "cannot_delete_call_log" }, 400);

  const isParticipant = message.customer_id === user.sub || message.rider_id === user.sub || user.role === "admin";
  if (!isParticipant) return c.json({ error: "forbidden" }, 403);

  if (parsed.data.scope === "everyone") {
    if (message.sender_id !== user.sub && user.role !== "admin") {
      return c.json({ error: "forbidden", message: "You can only delete your own messages for everyone." }, 403);
    }
    if (message.media_key) {
      await getR2Bucket()
        .delete(message.media_key as string)
        .catch(() => {});
    }
    await db.execute({
      sql: "UPDATE chat_messages SET deleted_at = datetime('now'), deleted_by = ?, body = '', media_key = NULL WHERE id = ?",
      args: [user.sub, messageId],
    });
    return c.json({ ok: true, scope: "everyone" });
  }

  if (user.sub === message.customer_id) {
    await db.execute({ sql: "UPDATE chat_messages SET hidden_for_customer = 1 WHERE id = ?", args: [messageId] });
  } else if (user.sub === message.rider_id) {
    await db.execute({ sql: "UPDATE chat_messages SET hidden_for_rider = 1 WHERE id = ?", args: [messageId] });
  }
  return c.json({ ok: true, scope: "me" });
});

/**
 * Streams a chat photo or voice note from R2. Not scoped to a particular
 * order in the URL — a message shown in a thread view may belong to an
 * older order than whichever one's currently open (see GET /orders/:id/chat
 * above) — so access is checked against the message's own denormalized
 * customer_id/rider_id instead.
 */
orderRoutes.get("/chat/media/:messageId", async (c) => {
  const messageId = c.req.param("messageId") as string;
  const user = c.get("user");

  const res = await db.execute({
    sql: "SELECT media_key, customer_id, rider_id, sender_id, type, played_at FROM chat_messages WHERE id = ?",
    args: [messageId],
  });
  const row = res.rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.customer_id !== user.sub && row.rider_id !== user.sub && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }
  const key = row.media_key as string | null;
  if (!key) return c.json({ error: "not_found" }, 404);

  // Fetching the blob of a voice note is what "playing" it means client-side
  // (OrderChat only calls this on tap, never eagerly) — record it as played
  // the first time anyone other than the sender does, powering the
  // green/blue unplayed/played bubble color.
  if (row.type === "voice" && row.sender_id !== user.sub && !row.played_at) {
    background(c, db.execute({ sql: "UPDATE chat_messages SET played_at = datetime('now') WHERE id = ?", args: [messageId] }));
  }

  const bucket = getR2Bucket();
  const object = await bucket.get(key);
  if (!object) return c.json({ error: "not_found" }, 404);

  return new Response(object.body, {
    headers: uploadResponseHeaders(object.httpMetadata?.contentType, "application/octet-stream"),
  });
});

function chatPreview(type: unknown, body: unknown): string {
  if (type === "image") return "📷 Photo";
  if (type === "voice") return "🎤 Voice message";
  if (type === "call") return "📞 " + ((body as string | null) ?? "Call");
  return (body as string | null) ?? "";
}

/** Who should be notified about a new message — the other party in a
 * customer/rider pair, or (a support intervention) both of them when the
 * sender is an admin. Empty when there's no counterpart yet (no rider
 * assigned) or the only other party is the sender themself. */
function chatRecipientIds(order: Row, senderId: string, senderRole: string): string[] {
  const customerId = order.customer_id as string;
  const riderId = order.rider_id as string | null;
  if (senderRole === "admin") {
    return [customerId, riderId].filter((rid): rid is string => !!rid && rid !== senderId);
  }
  const recipientId = senderId === customerId ? riderId : customerId;
  return recipientId ? [recipientId] : [];
}

/** Runs a best-effort background task past the point the response is sent.
 * On a Cloudflare Worker, ctx.waitUntil keeps the task alive after the
 * response returns; outside one (local Node dev) there's no such hook, so
 * it just runs unawaited — the process stays up on its own there. */
function background(c: Context, task: Promise<unknown>): void {
  const settled = task.catch((err) => console.error("Background task failed:", err));
  try {
    c.executionCtx.waitUntil(settled);
  } catch {
    void settled;
  }
}

/** Every counterpart this user has ever exchanged chat messages with, most recent first — powers the Chat tab's conversation list. */
orderRoutes.get("/chat/threads", async (c) => {
  const user = c.get("user");
  const isCustomer = user.role === "customer";

  const res = await db.execute(
    isCustomer
      ? {
          sql: `SELECT r.user_id as counterpart_id, u.name as counterpart_name, r.profile_photo_key,
                       MAX(cm.created_at) as last_at
                FROM chat_messages cm
                JOIN riders r ON r.user_id = cm.rider_id
                JOIN users u ON u.id = r.user_id
                WHERE cm.customer_id = ?
                GROUP BY r.user_id
                ORDER BY last_at DESC`,
          args: [user.sub],
        }
      : {
          sql: `SELECT cm.customer_id as counterpart_id, u.name as counterpart_name, u.profile_photo_key,
                       MAX(cm.created_at) as last_at
                FROM chat_messages cm
                JOIN users u ON u.id = cm.customer_id
                WHERE cm.rider_id = ?
                GROUP BY cm.customer_id
                ORDER BY last_at DESC`,
          args: [user.sub],
        },
  );

  const readsRes = await db.execute({
    sql: "SELECT counterpart_id, last_read_at FROM chat_reads WHERE user_id = ?",
    args: [user.sub],
  });
  const lastReadAt = new Map((readsRes.rows as Row[]).map((r) => [r.counterpart_id as string, r.last_read_at as string]));

  const threads = await Promise.all(
    (res.rows as Row[]).map(async (row) => {
      const counterpartId = row.counterpart_id as string;
      const [custId, ridId] = isCustomer ? [user.sub, counterpartId] : [counterpartId, user.sub];
      // Best-effort: this poll runs app-wide (BottomNav) while the user is
      // signed in at all, not just while a specific thread is open — the
      // broadest available "reached their device" signal for delivered ticks.
      background(
        c,
        db.execute({
          sql: "UPDATE chat_messages SET delivered_at = datetime('now') WHERE customer_id = ? AND rider_id = ? AND sender_id != ? AND delivered_at IS NULL",
          args: [custId, ridId, user.sub],
        }),
      );
      const lastRes = await db.execute({
        sql: isCustomer
          ? "SELECT type, body, sender_id FROM chat_messages WHERE customer_id = ? AND rider_id = ? ORDER BY created_at DESC LIMIT 1"
          : "SELECT type, body, sender_id FROM chat_messages WHERE rider_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 1",
        args: [user.sub, counterpartId],
      });
      const last = lastRes.rows[0] as Row | undefined;
      const lastAt = row.last_at as string;
      const readAt = lastReadAt.get(counterpartId);
      const unread = last?.sender_id !== user.sub && (!readAt || lastAt > readAt);
      return {
        counterpartId,
        counterpartName: row.counterpart_name as string,
        counterpartHasPhoto: !!row.profile_photo_key,
        lastMessagePreview: chatPreview(last?.type, last?.body),
        lastMessageAt: lastAt,
        unread,
      };
    }),
  );

  const peebee = await loadPeebeeThread(user.sub).catch(() => null);
  if (peebee) {
    threads.push({
      counterpartId: "peebee",
      counterpartName: "Peebee",
      counterpartHasPhoto: false,
      lastMessagePreview: peebee.preview,
      lastMessageAt: peebee.lastAt,
      unread: peebee.unread,
    });
  }

  return c.json({ threads });
});

/**
 * Opens a conversation by counterpart rather than by order — resolves the
 * most recent order shared with them (where any new message gets attached)
 * plus their display info and the full cross-order message history.
 */
orderRoutes.get("/chat/threads/:counterpartId", async (c) => {
  const counterpartId = c.req.param("counterpartId") as string;
  const user = c.get("user");
  if (counterpartId === "peebee") {
    const peebee = await loadPeebeeThread(user.sub).catch(() => null);
    return c.json({
      orderId: "",
      counterpartName: "Peebee",
      counterpartHasPhoto: false,
      messages: peebee ? [{ id: "peebee-latest", body: peebee.preview, created_at: peebee.lastAt, sender_role: "system" }] : [],
    });
  }
  const isCustomer = user.role === "customer";
  const customerId = isCustomer ? user.sub : counterpartId;
  const riderId = isCustomer ? counterpartId : user.sub;

  const orderRes = await db.execute({
    sql: "SELECT id FROM orders WHERE customer_id = ? AND rider_id = ? ORDER BY updated_at DESC LIMIT 1",
    args: [customerId, riderId],
  });
  const orderId = orderRes.rows[0]?.id as string | undefined;
  if (!orderId) return c.json({ error: "not_found" }, 404);

  const counterpartRes = await db.execute(
    isCustomer
      ? { sql: "SELECT u.name, r.profile_photo_key FROM users u LEFT JOIN riders r ON r.user_id = u.id WHERE u.id = ?", args: [counterpartId] }
      : { sql: "SELECT name, profile_photo_key FROM users WHERE id = ?", args: [counterpartId] },
  );
  const counterpart = counterpartRes.rows[0] as Row | undefined;
  if (!counterpart) return c.json({ error: "not_found" }, 404);

  const messages = await loadThreadMessages(customerId, riderId, user.sub);

  return c.json({
    orderId,
    counterpartName: counterpart.name,
    counterpartHasPhoto: !!counterpart.profile_photo_key,
    messages,
  });
});
