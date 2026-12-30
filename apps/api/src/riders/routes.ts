import { settleRiderTopup } from "../wallet/topup-settle.js";
import { withdrawalNumberBlocked } from "../account/number-verification.js";
import { demoPeopleFilter } from "../practice/people.js";
import { isRiderProfileComplete, type MobileMoneyNetwork, type Rider } from "@peebee/shared";
import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { getRiderChargeNumber } from "./momo-number.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { haversineKm } from "../lib/geo.js";
import { newId } from "../lib/ids.js";
import { ensureRiderCode } from "../lib/profile-codes.js";
import { trackOnline } from "../offers/incentives.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { clientIp } from "../lib/ratelimit.js";
import { getDeliverySettings, getLugandaAudioSettings, getMonetizationSettings, getPlatformEnvironment, getProSettings, getRiderReserveSettings, getRideExtrasSettings, getWalletAccountSettings } from "../lib/settings.js";
import { beyondRiderRange, currentVisibilityRadiusKm, orderMatchPoint, riderRangeKm } from "../orders/matching.js";
import { redactOrders, toOpenJob } from "../orders/visibility.js";
import { computeBidding, loadBiddingContext } from "../orders/bidding.js";
import { offerSummary, rideExtrasAvailable, timestampMs } from "../orders/ride-extras.js";
import { isCarOrder } from "../car/service.js";
import {
  checkPaymentStatus,
  initiateCollection,
  initiateDisbursement,
  paymentProviderErrorResponse,
  paymentProviderHttpStatus,
  UnsupportedNetworkError,
} from "../payments/service.js";
import { isCashDepositOk } from "../lib/monetization.js";
import { getRiderSubscriptionView, isSubscriptionCurrent, nextPaidThrough } from "./subscription.js";
import { getRiderProSubscriptionView, nextProPaidThrough } from "./pro-subscription.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";

export const riderRoutes = new Hono();

type Row = Record<string, unknown>;

const applySchema = z.object({
  area: z.string().max(120).optional(),
  vehicleInfo: z.string().max(120).optional(),
  bio: z.string().max(300).optional(),
  momoMsisdn: z.string().min(6).max(20).optional(),
  firstName: z.string().min(1).max(60).optional(),
  lastName: z.string().min(1).max(60).optional(),
  email: z.string().email().max(120).optional(),
  altPhone: z.string().min(6).max(20).optional(),
  stageAddress: z.string().min(1).max(240).optional(),
  homeAddress: z.string().min(1).max(240).optional(),
  stageLat: z.number().optional(),
  stageLng: z.number().optional(),
  stageName: z.string().min(1).max(120).optional(),
  stageChairmanName: z.string().min(1).max(120).optional(),
  stageChairmanContact: z.string().min(6).max(20).optional(),
  emergencyContactName: z.string().min(1).max(120).optional(),
  emergencyContactPhone: z.string().min(6).max(20).optional(),
});

/** Rider self-registers/updates their profile. Verification stays manual (mock admin approval). */
riderRoutes.post("/riders/apply", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const parsed = applySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;

  if (d.email) {
    await db.execute({
      sql: "UPDATE users SET email = ?, updated_at = datetime('now') WHERE id = ?",
      args: [d.email, user.sub],
    });
  }
  if (d.firstName && d.lastName) {
    await db.execute({
      sql: "UPDATE users SET name = ?, updated_at = datetime('now') WHERE id = ?",
      args: [`${d.firstName} ${d.lastName}`, user.sub],
    });
  }

  await db.execute({
    sql: `INSERT INTO riders (
            user_id, area, vehicle_info, momo_msisdn, first_name, last_name, alt_phone,
            stage_address, home_address, stage_lat, stage_lng, stage_name,
            stage_chairman_name, stage_chairman_contact, emergency_contact_name, emergency_contact_phone
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET
            area = excluded.area,
            vehicle_info = excluded.vehicle_info,
            momo_msisdn = excluded.momo_msisdn,
            first_name = excluded.first_name,
            last_name = excluded.last_name,
            alt_phone = excluded.alt_phone,
            stage_address = excluded.stage_address,
            home_address = excluded.home_address,
            stage_lat = excluded.stage_lat,
            stage_lng = excluded.stage_lng,
            stage_name = excluded.stage_name,
            stage_chairman_name = excluded.stage_chairman_name,
            stage_chairman_contact = excluded.stage_chairman_contact,
            emergency_contact_name = excluded.emergency_contact_name,
            emergency_contact_phone = excluded.emergency_contact_phone,
            updated_at = datetime('now')`,
    args: [
      user.sub,
      d.area ?? null,
      d.vehicleInfo ?? null,
      d.momoMsisdn ?? null,
      d.firstName ?? null,
      d.lastName ?? null,
      d.altPhone ?? null,
      d.stageAddress ?? null,
      d.homeAddress ?? null,
      d.stageLat ?? null,
      d.stageLng ?? null,
      d.stageName ?? null,
      d.stageChairmanName ?? null,
      d.stageChairmanContact ?? null,
      d.emergencyContactName ?? null,
      d.emergencyContactPhone ?? null,
    ],
  });
  // The rider's own words for customers; saved only once the bio migration is in.
  if (d.bio !== undefined && (await hasColumn("riders", "bio"))) {
    await db.execute({ sql: "UPDATE riders SET bio = ? WHERE user_id = ?", args: [d.bio.trim() || null, user.sub] });
  }
  await ensureRiderCode(user.sub);

  const res = await db.execute({ sql: "SELECT * FROM riders WHERE user_id = ?", args: [user.sub] });
  const rider = res.rows[0] as unknown as Rider;
  if (isRiderProfileComplete(rider) && !rider.profile_completed_at) {
    await db.execute({
      sql: "UPDATE riders SET profile_completed_at = datetime('now') WHERE user_id = ?",
      args: [user.sub],
    });
    rider.profile_completed_at = new Date().toISOString();
  }

  return c.json({ rider });
});

const MAX_ID_DOCUMENT_BYTES = 8 * 1024 * 1024;
const ALLOWED_ID_MIME = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** Uploads the rider's National ID scan to R2 for manual admin verification only — never served publicly. */
riderRoutes.post("/riders/id-document", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "missing_file" }, 400);
  if (!ALLOWED_ID_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type" }, 400);
  if (file.size > MAX_ID_DOCUMENT_BYTES) return c.json({ error: "file_too_large" }, 400);

  const ext = extensionForMime(file.type, "bin");
  const key = `riders/${user.sub}/national-id.${ext}`;
  const bucket = getR2Bucket();
  await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });

  await db.execute({
    sql: "UPDATE riders SET national_id_key = ?, updated_at = datetime('now') WHERE user_id = ?",
    args: [key, user.sub],
  });

  const res = await db.execute({ sql: "SELECT * FROM riders WHERE user_id = ?", args: [user.sub] });
  const rider = res.rows[0] as unknown as Rider;
  if (isRiderProfileComplete(rider) && !rider.profile_completed_at) {
    await db.execute({
      sql: "UPDATE riders SET profile_completed_at = datetime('now') WHERE user_id = ?",
      args: [user.sub],
    });
    rider.profile_completed_at = new Date().toISOString();
  }

  return c.json({ rider });
});

const MAX_PROFILE_PHOTO_BYTES = 4 * 1024 * 1024;
const ALLOWED_PHOTO_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Uploads the rider's own face photo — mandatory for profile completion
 * (see isRiderProfileComplete in @peebee/shared). Unlike the National ID scan,
 * this one is meant to be seen: it's what a customer sees on their order
 * once a rider takes it, so it builds the same trust a driver photo does in
 * any ride-hailing app. Served back via GET /riders/:userId/photo, not
 * fully public.
 */
riderRoutes.post("/riders/profile-photo", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "missing_file" }, 400);
  if (!ALLOWED_PHOTO_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type" }, 400);
  if (file.size > MAX_PROFILE_PHOTO_BYTES) return c.json({ error: "file_too_large" }, 400);

  const ext = extensionForMime(file.type, "jpg");
  const key = `riders/${user.sub}/profile-photo.${ext}`;
  const bucket = getR2Bucket();
  await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });

  await db.execute({
    sql: "UPDATE riders SET profile_photo_key = ?, updated_at = datetime('now') WHERE user_id = ?",
    args: [key, user.sub],
  });

  const res = await db.execute({ sql: "SELECT * FROM riders WHERE user_id = ?", args: [user.sub] });
  const rider = res.rows[0] as unknown as Rider;
  if (isRiderProfileComplete(rider) && !rider.profile_completed_at) {
    await db.execute({
      sql: "UPDATE riders SET profile_completed_at = datetime('now') WHERE user_id = ?",
      args: [user.sub],
    });
    rider.profile_completed_at = new Date().toISOString();
  }

  return c.json({ rider });
});

/**
 * Streams a rider's profile photo. Broader than the National ID endpoint on
 * purpose — a face photo is meant to build trust, not stay hidden — but
 * still not open to just anyone: the rider themself, admins, and a customer
 * who has an order matched to this rider or an application from them.
 */
riderRoutes.get("/riders/:userId/photo", requireAuth, async (c) => {
  const userId = c.req.param("userId") as string;
  const user = c.get("user");

  if (user.sub !== userId && user.role !== "admin") {
    const related = await db.execute({
      sql: `SELECT 1 FROM orders o WHERE o.customer_id = ?
            AND (o.rider_id = ? OR EXISTS (
              SELECT 1 FROM order_applications a WHERE a.order_id = o.id AND a.rider_id = ?
            )) LIMIT 1`,
      args: [user.sub, userId, userId],
    });
    if (related.rows.length === 0) return c.json({ error: "forbidden" }, 403);
  }

  const res = await db.execute({ sql: "SELECT profile_photo_key FROM riders WHERE user_id = ?", args: [userId] });
  const key = res.rows[0]?.profile_photo_key as string | null | undefined;
  if (!key) return c.json({ error: "not_found" }, 404);

  const bucket = getR2Bucket();
  const object = await bucket.get(key);
  if (!object) return c.json({ error: "not_found" }, 404);

  return new Response(object.body, {
    headers: { ...uploadResponseHeaders(object.httpMetadata?.contentType, "image/jpeg"), "Cache-Control": "private, max-age=3600" },
  });
});

const statusSchema = z.object({ online: z.boolean() });

riderRoutes.post("/riders/status", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const parsed = statusSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  await db.execute({
    sql: "UPDATE riders SET is_online = ?, updated_at = datetime('now') WHERE user_id = ?",
    args: [parsed.data.online ? 1 : 0, user.sub],
  });
  const res = await db.execute({ sql: "SELECT * FROM riders WHERE user_id = ?", args: [user.sub] });
  if (res.rows.length === 0) return c.json({ error: "not_a_rider" }, 404);
  await trackOnline(user.sub, parsed.data.online);
  return c.json({ rider: res.rows[0] });
});

const voicePreferenceSchema = z.object({ voice: z.string().max(60).nullable() });

/** A rider's one standing Luganda-voice choice — applies to every list/order
 * they listen to from then on (see GET /orders/:id/list-audio). Deliberately
 * a narrow endpoint of its own rather than folded into POST /riders/apply:
 * that flow is KYC profile data awaiting admin verification, and this isn't. */
riderRoutes.put("/riders/me/voice-preference", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const parsed = voicePreferenceSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  if (parsed.data.voice != null) {
    const { voices } = await getLugandaAudioSettings();
    if (!voices.some((v) => v.id === parsed.data.voice)) return c.json({ error: "unknown_voice" }, 400);
  }

  await db.execute({
    sql: "UPDATE riders SET preferred_lug_voice = ?, updated_at = datetime('now') WHERE user_id = ?",
    args: [parsed.data.voice, user.sub],
  });
  const res = await db.execute({ sql: "SELECT * FROM riders WHERE user_id = ?", args: [user.sub] });
  if (res.rows.length === 0) return c.json({ error: "not_a_rider" }, 404);
  return c.json({ rider: res.rows[0] });
});

riderRoutes.get("/riders/me", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const res = await db.execute({ sql: "SELECT * FROM riders WHERE user_id = ?", args: [user.sub] });
  return c.json({ rider: res.rows[0] ?? null });
});

/** The restaurants of a combined delivery in pickup order, e.g. "Kitchen A → Kitchen B" (NULL for a single order). */
const BUNDLE_PICKUPS_SQL = `(SELECT GROUP_CONCAT(name, ' → ') FROM (
  SELECT COALESCE(br.name, b.pickup_area, 'Pickup') AS name FROM orders b LEFT JOIN restaurants br ON br.id = b.restaurant_id
  WHERE b.delivery_bundle_id = o.delivery_bundle_id ORDER BY CASE WHEN b.id = b.delivery_bundle_id THEN 0 ELSE 1 END, b.created_at, b.id))`;

/** Rider's own assigned orders (any stage before Settle). */
riderRoutes.get("/riders/me/orders", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const bundleFilter = await hasColumn("orders", "delivery_bundle_id")
    ? "AND (o.delivery_bundle_id IS NULL OR o.id=o.delivery_bundle_id)"
    : "";
  const ownPickups = await hasColumn("orders", "delivery_bundle_id")
    ? `, (CASE WHEN o.delivery_bundle_id IS NULL THEN 1 ELSE (SELECT COUNT(*) FROM orders bundled WHERE bundled.delivery_bundle_id=o.delivery_bundle_id) END) AS bundle_order_count, ${BUNDLE_PICKUPS_SQL} AS bundle_pickups`
    : "";
  const res = await db.execute({
    sql: `SELECT o.*, u.name as customer_name${ownPickups} FROM orders o
          LEFT JOIN users u ON u.id = o.customer_id
          WHERE o.rider_id = ? AND o.environment = ? ${bundleFilter} ORDER BY o.updated_at DESC`,
    args: [user.sub, await getPlatformEnvironment()],
  });
  return c.json({ orders: redactOrders(res.rows as Row[], user) });
});

/**
 * Unmatched orders open to this rider right now — every order eventually
 * shows up for every verified/online rider, but the staged radius broadcast
 * (see ../orders/matching.js) means the nearest riders see each one first:
 * 1km, then 2km, then 3km, then everyone regardless of distance. A rider
 * has to be online to see anything here, same as for auto-matching.
 */
riderRoutes.get("/riders/jobs/available", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const balanceColumn = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  const riderRes = await db.execute({
    sql: `SELECT verified, is_online, stage_lat, stage_lng, subscription_status, subscription_paid_through, ${balanceColumn} as wallet_balance
          FROM riders WHERE user_id = ?`,
    args: [user.sub],
  });
  const rider = riderRes.rows[0] as Row | undefined;
  if (!rider?.verified || !rider.is_online) {
    return c.json({ jobs: [] });
  }
  // Use the same active-job restriction as the atomic assignment guard.
  // Showing these cards to a busy rider made Claim fail and reappear forever.
  const active = await db.execute({sql: "SELECT id FROM orders WHERE rider_id=? AND environment=? AND stage NOT IN ('Settle','Cancelled') LIMIT 1", args: [user.sub, environment]});
  if (active.rows.length) return c.json({jobs: []});

  const monetizationSettings = await getMonetizationSettings();
  if (monetizationSettings.subscriptionEnabled && !isSubscriptionCurrent(rider)) {
    return c.json({ jobs: [] });
  }
  const reserve = await getRiderReserveSettings();
  if (!isCashDepositOk(Number(rider.wallet_balance) || 0, monetizationSettings.cashFeeSource, reserve)) {
    return c.json({ jobs: [] });
  }

  const { serviceRangeKm } = await getDeliverySettings();
  const rangeKm = await riderRangeKm(user.sub);
  const riderLat = rider.stage_lat as number | null;
  const riderLng = rider.stage_lng as number | null;
  const bundleFilter = await hasColumn("orders", "delivery_bundle_id")
    ? "AND (o.delivery_bundle_id IS NULL OR o.id=o.delivery_bundle_id)"
    : "";
  const bundleHoldFilter = await hasColumn("orders", "delivery_bundle_hold")
    ? "AND (COALESCE(o.delivery_bundle_hold,0)=0 OR o.created_at<=datetime('now','-30 minutes'))"
    : "";
  const bundleCount = await hasColumn("orders", "delivery_bundle_id")
    ? `CASE WHEN o.delivery_bundle_id IS NULL THEN 1 ELSE (SELECT COUNT(*) FROM orders bundled WHERE bundled.delivery_bundle_id=o.delivery_bundle_id) END AS bundle_order_count,
       ${BUNDLE_PICKUPS_SQL} AS bundle_pickups`
    : "1 AS bundle_order_count, NULL AS bundle_pickups";

  // Peebee Car rides are for car drivers only — never in the boda feed.
  const carFilter = (await hasTable("car_bookings")) ? "AND NOT EXISTS (SELECT 1 FROM car_bookings cb WHERE cb.order_id = o.id)" : "";
  const supportsStoreId = (await hasColumn("orders", "store_id")) && (await hasTable("stores"));
  const storeJoin = supportsStoreId ? "LEFT JOIN stores st ON st.id = o.store_id" : "";
  const storeFields = supportsStoreId ? "st.name as store_name, st.category as store_category," : "";
  const laundryBagsSql = (await hasColumn("orders", "laundry_job_id"))
    ? ", (SELECT COALESCE(SUM(count), 0) FROM laundry_order_lines WHERE job_id = o.laundry_job_id AND kind = 'package') AS laundry_bag_count"
    : "";
  const reserveField=await hasTable("bundle_resolutions") ? ",(SELECT COALESCE(SUM(CASE WHEN br.funded_order=o.id THEN br.reserve ELSE br.separate_reserve END),0) FROM bundle_resolutions br WHERE br.funded_order=o.id OR br.separate_order=o.id) AS extra_fare" : "";
  const [res, appliedRes] = await Promise.all([
    db.execute({
      sql: `SELECT o.*, u.name as customer_name, r.name as restaurant_name, ${storeFields} ${bundleCount}${laundryBagsSql}${reserveField} FROM orders o
            LEFT JOIN users u ON u.id = o.customer_id
            LEFT JOIN restaurants r ON r.id = o.restaurant_id
            ${storeJoin}
            WHERE o.rider_id IS NULL AND o.stage IN ('Create', 'Match') AND o.environment = ? ${carFilter}
            AND o.id NOT IN (SELECT order_id FROM order_rider_exclusions WHERE rider_id = ?) ${bundleFilter} ${bundleHoldFilter}
            ORDER BY o.created_at ASC`,
      args: [environment, user.sub],
    }),
    db.execute({
      sql: "SELECT order_id FROM order_applications WHERE rider_id = ? AND status = 'pending'",
      args: [user.sub],
    }),
  ]);
  const appliedOrderIds = new Set((appliedRes.rows as Row[]).map((r) => r.order_id as string));
  const biddingContext = await loadBiddingContext();
  // Name your fare (0104): offers on open rides + this rider's own open counters.
  const offersOn = (res.rows as Row[]).some((order) => order.fare_offer != null) && (await rideExtrasAvailable()).offers;
  const extrasSettings = offersOn ? await getRideExtrasSettings() : null;
  const myCounters = new Map<string, { id: string; amount: number; expiresAt: string | null }>();
  if (offersOn) {
    const counters = await db.execute({
      sql: `SELECT id, order_id, proposed_total, expires_at FROM fee_proposals
            WHERE rider_id = ? AND kind = 'counter' AND status = 'pending'`,
      args: [user.sub],
    });
    for (const row of counters.rows as Row[]) {
      if (timestampMs(row.expires_at) > Date.now()) {
        myCounters.set(String(row.order_id), { id: String(row.id), amount: Number(row.proposed_total), expiresAt: (row.expires_at as string | null) ?? null });
      }
    }
  }

  const jobs = (res.rows as Row[])
    .map((order) => {
      const matchPoint = orderMatchPoint(order);
      const distanceKm =
        matchPoint && riderLat != null && riderLng != null
          ? haversineKm(matchPoint.lat, matchPoint.lng, riderLat, riderLng)
          : null;
      const visibleRadiusKm = currentVisibilityRadiusKm(order.updated_at as string);
      const visible = (distanceKm == null || visibleRadiusKm == null || distanceKm <= visibleRadiusKm) && !beyondRiderRange(distanceKm, rangeKm);
      return {
        job: toOpenJob(order.extra_fare ? {...order, delivery_fee:Number(order.delivery_fee)+Number(order.extra_fare),estimated_total:Number(order.estimated_total)+Number(order.extra_fare)} : order, {
          distanceKm: distanceKm != null ? Math.round(distanceKm * 10) / 10 : null,
          outOfServiceRange: distanceKm != null && distanceKm > serviceRangeKm,
          applied: appliedOrderIds.has(order.id as string),
          bidding: (() => {
            const b = computeBidding(order, biddingContext.settings, biddingContext.enabledModes);
            return b.active ? { appPrice: b.appPrice, min: b.min, max: b.max } : null;
          })(),
          fareOffer: (() => {
            const summary = extrasSettings ? offerSummary(order, extrasSettings) : null;
            return summary
              ? { amount: summary.amount, quote: summary.quote, min: summary.min, max: summary.max, expiresAt: summary.expiresAt, expired: summary.expired, myCounter: myCounters.get(String(order.id)) ?? null }
              : null;
          })(),
        }),
        sortKey: distanceKm ?? Infinity,
        visible,
      };
    })
    .filter((entry) => entry.visible)
    .sort((a, b) => a.sortKey - b.sortKey);

  return c.json({ jobs: jobs.map((entry) => entry.job) });
});

/**
 * Item-level detail for a still-open job — the available-jobs feed itself
 * withholds this (see orders/visibility.ts: toOpenJob), since that feed
 * reaches every online rider including all the ones who never take it. A
 * rider actually deciding whether to claim or apply for one specific job
 * reasonably wants to see what's on the list first, so this exists as a
 * separate, deliberate lookup rather than widening the feed itself.
 * Same eligibility window as the feed: still unclaimed, still open
 * (Create/Match), and not one this rider's been excluded from.
 */
riderRoutes.get("/riders/jobs/:id/preview", requireAuth, requireRole("rider"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");

  const riderRes = await db.execute({
    sql: "SELECT verified, is_online, stage_lat, stage_lng FROM riders WHERE user_id = ?",
    args: [user.sub],
  });
  const rider = riderRes.rows[0] as Row | undefined;
  if (!rider?.verified || !rider.is_online) {
    return c.json({ error: "forbidden" }, 403);
  }

  const orderRes = await db.execute({
    sql: "SELECT id, type, list_id, rider_id, stage, pickup_lat, pickup_lng, destination_lat, destination_lng FROM orders WHERE id = ?",
    args: [id],
  });
  const order = orderRes.rows[0] as Row | undefined;
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.rider_id || !["Create", "Match"].includes(order.stage as string) || (await isCarOrder(id))) {
    return c.json({ error: "not_available", message: "This job is no longer open." }, 409);
  }

  const excludedRes = await db.execute({
    sql: "SELECT 1 FROM order_rider_exclusions WHERE order_id = ? AND rider_id = ?",
    args: [id, user.sub],
  });
  if (excludedRes.rows.length > 0) {
    return c.json({ error: "not_available", message: "This job is no longer open." }, 409);
  }
  const matchPoint = orderMatchPoint(order);
  if (matchPoint && rider.stage_lat != null && rider.stage_lng != null) {
    const distanceKm = haversineKm(matchPoint.lat, matchPoint.lng, Number(rider.stage_lat), Number(rider.stage_lng));
    if (beyondRiderRange(distanceKm, await riderRangeKm(user.sub))) {
      return c.json({ error: "out_of_range", message: "This job is outside your range." }, 403);
    }
  }

  const items =
    order.type === "shopping"
      ? (
          await db.execute({
            sql: "SELECT id, list_id, name, quantity, note, unit_price FROM list_items WHERE list_id = ?",
            args: [order.list_id as string],
          })
        ).rows
      : [];

  return c.json({ items });
});

// ---------------------------------------------------------------------------
// Wallet — escrow payouts land here at Settle instead of going straight to
// mobile money; riders withdraw the balance out whenever they want.
// ---------------------------------------------------------------------------

riderRoutes.get("/riders/me/wallet", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const balanceColumn = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  const [riderRes, monetizationSettings, reserve, withdrawalsRes, walletSettings, personalWalletActive, transferSchemaReady, personalWalletActivationAvailable] = await Promise.all([
    db.execute({ sql: `SELECT ${balanceColumn} as wallet_balance FROM riders WHERE user_id = ?`, args: [user.sub] }),
    getMonetizationSettings(),
    getRiderReserveSettings(),
    db.execute({
      sql: "SELECT * FROM wallet_withdrawals WHERE rider_id = ? AND environment = ? ORDER BY created_at DESC LIMIT 20",
      args: [user.sub, environment],
    }),
    getWalletAccountSettings(),
    personalWalletIsActive(user.sub),
    hasTable("provider_wallet_transfers"),
    hasTable("personal_wallets"),
  ]);
  const balance = (riderRes.rows[0]?.wallet_balance as number | undefined) ?? 0;
  // Only meaningful in "deposit" mode — see isCashDepositOk. In "wallet"
  // mode a negative balance is fine and doesn't block anything but a
  // withdrawal, so there's nothing to top up on demand.
  const depositRequired = monetizationSettings.cashFeeSource === "deposit" && reserve.enabled;
  return c.json({
    walletType: "rider_work",
    balance,
    withdrawals: withdrawalsRes.rows,
    personalWalletActive,
    personalWalletActivationAvailable,
    providerWalletTransfersEnabled: walletSettings.providerTransfersEnabled && transferSchemaReady,
    transferableBalance: Math.max(0, balance - (reserve.enabled ? reserve.amount : 0)),
    depositRequired,
    requiredDeposit: depositRequired ? reserve.amount : 0,
    depositShortfall: depositRequired ? Math.max(0, reserve.amount - balance) : 0,
  });
});

const riderTopupSchema = z.object({
  amount: z.number().int().positive(),
  msisdn: z.string().min(6).max(20),
});

/** A rider funding their own wallet, mobile money in — the only way
 * "deposit" mode's required balance can be topped back up (escrow payouts
 * are the only other thing that credits this balance, and don't happen on
 * demand). No cap here the way the customer wallet has one: this is a
 * rider putting their own money on deposit with the platform, not a
 * store-of-value the platform is trying to limit exposure on. */
riderRoutes.post("/riders/me/wallet/topup", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const parsed = riderTopupSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const { amount, msisdn } = parsed.data;
  const environment = await getPlatformEnvironment();

  const topupId = newId("rwtu");
  try {
    const initiated = await initiateCollection({
      referenceId: topupId,
      msisdn,
      amount,
      name: user.name,
      forceMock: environment === "sandbox",
    });

    await db.execute({
      sql: `INSERT INTO rider_wallet_topups (id, rider_id, amount, provider, provider_ref, msisdn, network, status, environment)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      args: [topupId, user.sub, amount, initiated.provider, initiated.providerRef, msisdn, initiated.network, environment],
    });

    return c.json({ topupId, status: "pending", network: initiated.network, redirectUrl: initiated.redirectUrl }, 201);
  } catch (err) {
    if (err instanceof UnsupportedNetworkError) {
      return c.json({ error: "unsupported_network", message: err.message }, 400);
    }
    console.error("Rider wallet top-up request failed:", err);
    return c.json(
      paymentProviderErrorResponse(err, "Couldn't start that top-up just now. Please try again."),
      paymentProviderHttpStatus(err),
    );
  }
});

riderRoutes.get("/riders/me/wallet/topups/:id/refresh", requireAuth, requireRole("rider"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const res = await db.execute({ sql: "SELECT * FROM rider_wallet_topups WHERE id = ? AND rider_id = ?", args: [id, user.sub] });
  const topup = res.rows[0] as Row | undefined;
  if (!topup) return c.json({ error: "not_found" }, 404);
  if (topup.status !== "pending") return c.json({ topup });

  // The same settlement the background sweep and the provider webhooks use (../wallet/topup-settle.ts).
  const status = await settleRiderTopup(topup);
  return c.json({ topup: { ...topup, status } });
});

const withdrawSchema = z.object({
  // Omitted (or explicitly null) means "withdraw everything above the
  // reserve" — a rider can also name a smaller amount to leave more than
  // the admin-set minimum behind, entirely their call above that floor.
  amount: z.number().int().positive().optional(),
  // Which saved withdrawal number to pay out to — required whenever the
  // rider has 2 saved (there's no reasonable default to pick between two),
  // optional with 0 or 1 saved (falls back to the single one, or the
  // legacy riders.momo_msisdn field for anyone who hasn't saved one yet).
  mobileNumberId: z.string().optional(),
});

/**
 * Withdraws either the amount the rider asks for, or (with none given)
 * their full balance above the reserve — the admin-set minimum (if
 * enabled) that stays behind in their wallet, "presumed to keep the
 * account active" per the admin who asked for this; a rider can always
 * choose to leave more than that behind, just never less. Always operates
 * on whichever balance (live or sandbox) matches the currently active
 * platform environment — a sandbox withdrawal debits the sandbox balance
 * and its disbursement is forced through the mock adapter (see
 * ../payments/service.ts), so no sandbox activity can ever move real money
 * out to a real phone number, even with live credentials configured.
 */
riderRoutes.post("/riders/me/wallet/withdraw", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const parsed = withdrawSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const environment = await getPlatformEnvironment();
  const balanceColumn = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  const [riderRes, reserve, savedNumbersRes] = await Promise.all([
    db.execute({ sql: `SELECT ${balanceColumn} as wallet_balance, momo_msisdn FROM riders WHERE user_id = ?`, args: [user.sub] }),
    getRiderReserveSettings(),
    db.execute({
      sql: "SELECT id, phone FROM saved_mobile_numbers WHERE owner_id = ? AND purpose = 'withdrawal' ORDER BY is_primary DESC, created_at ASC",
      args: [user.sub],
    }),
  ]);
  const rider = riderRes.rows[0] as Row | undefined;
  if (!rider) return c.json({ error: "not_a_rider" }, 404);
  const balance = (rider.wallet_balance as number) ?? 0;
  const savedNumbers = savedNumbersRes.rows as Row[];

  // 2 saved numbers means there's no reasonable default — the rider has to
  // say which one this payout goes to. 0 or 1 falls back automatically (1
  // saved number, or the legacy single momo_msisdn field for anyone who
  // registered before this existed).
  let msisdn: string | null;
  if (savedNumbers.length >= 2) {
    if (!parsed.data.mobileNumberId) {
      return c.json(
        { error: "mobile_number_required", message: "Choose which mobile money number to withdraw to" },
        400,
      );
    }
    const chosen = savedNumbers.find((n) => n.id === parsed.data.mobileNumberId);
    if (!chosen) return c.json({ error: "invalid_mobile_number" }, 400);
    msisdn = chosen.phone as string;
  } else if (savedNumbers.length === 1) {
    msisdn = savedNumbers[0].phone as string;
  } else {
    msisdn = rider.momo_msisdn as string | null;
  }

  if (balance <= 0) {
    return c.json(
      {
        error: "no_balance",
        message:
          balance < 0
            ? `You owe ${Math.abs(balance).toLocaleString()} UGX from cash-order platform fees — your next digital job's payout will cover it automatically`
            : "Nothing to withdraw yet",
      },
      409,
    );
  }
  if (!msisdn) {
    return c.json({ error: "no_mobile_money", message: "Add a mobile money number in your profile first" }, 409);
  }
  const numberBlocked = await withdrawalNumberBlocked(user.sub, msisdn);
  if (numberBlocked) return c.json(numberBlocked, 409);

  const reserveAmount = reserve.enabled ? reserve.amount : 0;
  const maxWithdrawable = balance - reserveAmount;
  if (maxWithdrawable <= 0) {
    return c.json(
      {
        error: "below_minimum_balance",
        message: `A minimum of ${reserveAmount.toLocaleString()} UGX stays in your wallet — you don't have enough above that yet`,
      },
      409,
    );
  }

  const withdrawable = parsed.data.amount ?? maxWithdrawable;
  if (withdrawable > maxWithdrawable) {
    return c.json(
      {
        error: "amount_too_high",
        message:
          reserveAmount > 0
            ? `You can withdraw up to ${maxWithdrawable.toLocaleString()} UGX and still keep the ${reserveAmount.toLocaleString()} UGX minimum in your wallet`
            : `You only have ${maxWithdrawable.toLocaleString()} UGX available`,
      },
      409,
    );
  }

  // Debit FIRST and persist the pending wallet_withdrawals row atomically in one
  // batch before calling the external disbursement provider so a crash or DB
  // error can never burn the rider's balance with zero withdrawal record.
  const withdrawalId = newId("wd");
  try {
    await executeBatch([
      {
        sql: `UPDATE riders SET ${balanceColumn} = ${balanceColumn} - ?, updated_at = datetime('now') WHERE user_id = ? AND ${balanceColumn} = ?`,
        args: [withdrawable, user.sub, balance],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO wallet_withdrawals (id, rider_id, amount, provider, provider_ref, msisdn, network, status, environment)
              VALUES (?, ?, ?, 'pending', NULL, ?, NULL, 'pending', ?)`,
        args: [withdrawalId, user.sub, withdrawable, msisdn, environment],
      },
    ]);
  } catch {
    return c.json({ error: "balance_changed", message: "Your balance just changed — reopen the wallet and try again" }, 409);
  }

  try {
    const initiated = await initiateDisbursement({
      referenceId: withdrawalId,
      msisdn,
      amount: withdrawable,
      forceMock: environment === "sandbox",
    });
    await db.execute({
      sql: `UPDATE wallet_withdrawals SET provider = ?, provider_ref = ?, network = ?, updated_at = datetime('now')
            WHERE id = ? AND status = 'pending'`,
      args: [initiated.provider, initiated.providerRef, initiated.network, withdrawalId],
    });
  } catch (err) {
    // The debit already went through, so atomically mark failed and refund.
    await executeBatch([
      {
        sql: "UPDATE wallet_withdrawals SET status = 'failed', updated_at = datetime('now') WHERE id = ? AND status = 'pending'",
        args: [withdrawalId],
      },
      requireChangedRow,
      {
        sql: `UPDATE riders SET ${balanceColumn} = ${balanceColumn} + ?, updated_at = datetime('now') WHERE user_id = ?`,
        args: [withdrawable, user.sub],
      },
    ]).catch(() => {});
    if (err instanceof UnsupportedNetworkError) {
      return c.json({ error: "unsupported_network", message: err.message }, 400);
    }
    console.error("Withdrawal request failed:", err);
    return c.json({ error: "withdrawal_request_failed", message: "Couldn't reach mobile money. Please try again." }, 502);
  }

  return c.json({ withdrawalId, amount: withdrawable, status: "pending" }, 201);
});

/** Sandbox/mock testing has no public webhook target, so the client polls this instead. */
riderRoutes.get("/riders/me/wallet/withdrawals/:id/refresh", requireAuth, requireRole("rider"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const res = await db.execute({
    sql: "SELECT * FROM wallet_withdrawals WHERE id = ? AND rider_id = ?",
    args: [id, user.sub],
  });
  const withdrawal = res.rows[0] as Row | undefined;
  if (!withdrawal) return c.json({ error: "not_found" }, 404);
  if (withdrawal.status !== "pending") return c.json({ withdrawal });

  try {
    const status = await checkPaymentStatus({
      provider: withdrawal.provider as string,
      provider_ref: withdrawal.provider_ref as string | null,
      created_at: withdrawal.created_at as string,
      type: "disbursement",
      expectedAmount: Number(withdrawal.amount),
      expectedCurrency: "UGX",
    });
    if (status === "successful") {
      await db.execute({
        sql: "UPDATE wallet_withdrawals SET status = 'successful', updated_at = datetime('now') WHERE id = ? AND status = 'pending'",
        args: [id],
      });
    } else if (status === "failed") {
      // Atomically claim pending -> failed and refund into the withdrawal's own
      // stored environment so a failure between queries can never burn funds.
      const balanceColumn = withdrawal.environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
      await executeBatch([
        {
          sql: "UPDATE wallet_withdrawals SET status = 'failed', updated_at = datetime('now') WHERE id = ? AND status = 'pending'",
          args: [id],
        },
        requireChangedRow,
        {
          sql: `UPDATE riders SET ${balanceColumn} = ${balanceColumn} + ?, updated_at = datetime('now') WHERE user_id = ?`,
          args: [withdrawal.amount as number, user.sub],
        },
      ]).catch(() => {});
    }
    const updated = await db.execute({ sql: "SELECT * FROM wallet_withdrawals WHERE id = ?", args: [id] });
    return c.json({ withdrawal: updated.rows[0] });
  } catch (err) {
    console.error("Withdrawal status check failed:", err instanceof Error ? err.message : err, err);
    return c.json(
      { error: "status_check_failed", message: "Couldn't check the payout status just now. Please try again." },
      502,
    );
  }
});

/**
 * Self-service account closure — pays out the rider's ENTIRE balance,
 * reserve included (the reserve only ever applies to a normal withdrawal;
 * see the /wallet/withdraw handler above), then locks the account the
 * same way an admin suspension does. Refused outright if they've got an
 * order in flight, so a rider can't strand a customer mid-delivery by
 * closing their account out from under them.
 */
riderRoutes.post("/riders/me/close-account", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const balanceColumn = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";

  const activeOrder = await db.execute({
    sql: "SELECT 1 FROM orders WHERE rider_id = ? AND stage NOT IN ('Settle', 'Cancelled') AND environment = ? LIMIT 1",
    args: [user.sub, environment],
  });
  if (activeOrder.rows.length > 0) {
    return c.json(
      { error: "active_order", message: "Finish or hand back your current job before closing your account" },
      409,
    );
  }

  const [riderRes, savedNumbersRes] = await Promise.all([
    db.execute({ sql: `SELECT ${balanceColumn} as wallet_balance, momo_msisdn FROM riders WHERE user_id = ?`, args: [user.sub] }),
    db.execute({
      sql: "SELECT phone FROM saved_mobile_numbers WHERE owner_id = ? AND purpose = 'withdrawal' ORDER BY is_primary DESC, created_at ASC LIMIT 1",
      args: [user.sub],
    }),
  ]);
  const rider = riderRes.rows[0] as Row | undefined;
  if (!rider) return c.json({ error: "not_a_rider" }, 404);
  const balance = (rider.wallet_balance as number) ?? 0;
  if (balance < 0) {
    return c.json(
      { error: "outstanding_balance", balance, message: "Settle your negative work-wallet balance before closing your account." },
      409,
    );
  }
  const savedPrimary = savedNumbersRes.rows[0] as Row | undefined;
  const msisdn = (rider.momo_msisdn as string | null) ?? (savedPrimary?.phone as string | undefined) ?? null;

  if (balance > 0 && !msisdn) {
    return c.json(
      { error: "no_mobile_money", message: "Add a mobile money number in your profile first so we can pay out your balance" },
      409,
    );
  }
  if (balance > 0 && msisdn) {
    const numberBlocked = await withdrawalNumberBlocked(user.sub, msisdn);
    if (numberBlocked) return c.json(numberBlocked, 409);
  }

  if (balance > 0) {
    const debit = await db.execute({
      sql: `UPDATE riders SET ${balanceColumn} = 0, updated_at = datetime('now') WHERE user_id = ? AND ${balanceColumn} = ?`,
      args: [user.sub, balance],
    });
    if (debit.rowsAffected === 0) {
      return c.json({ error: "balance_changed", message: "Your balance just changed — reopen this and try again" }, 409);
    }

    const withdrawalId = newId("wd");
    try {
      const initiated = await initiateDisbursement({
        referenceId: withdrawalId,
        msisdn: msisdn as string,
        amount: balance,
        forceMock: environment === "sandbox",
      });
      await db.execute({
        sql: `INSERT INTO wallet_withdrawals (id, rider_id, amount, provider, provider_ref, msisdn, network, status, environment)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        args: [withdrawalId, user.sub, balance, initiated.provider, initiated.providerRef, msisdn, initiated.network, environment],
      });
    } catch (err) {
      // The debit already went through — hand the money back and refuse
      // to close the account, rather than lock them out of a balance
      // that never actually got paid out.
      await db.execute({
        sql: `UPDATE riders SET ${balanceColumn} = ${balanceColumn} + ?, updated_at = datetime('now') WHERE user_id = ?`,
        args: [balance, user.sub],
      });
      if (err instanceof UnsupportedNetworkError) {
        return c.json({ error: "unsupported_network", message: err.message }, 400);
      }
      console.error("Close-account payout failed:", err);
      return c.json(
        { error: "payout_failed", message: "Couldn't pay out your balance just now — your account was not closed. Please try again." },
        502,
      );
    }
  }

  await db.execute({
    sql: "UPDATE riders SET is_online = 0, updated_at = datetime('now') WHERE user_id = ?",
    args: [user.sub],
  });
  await db.execute({
    sql: "UPDATE users SET status = 'suspended', updated_at = datetime('now') WHERE id = ?",
    args: [user.sub],
  });
  await logActivity({
    actor: { sub: user.sub, name: user.name, adminRole: null },
    action: "rider.close_account",
    entityType: "user",
    entityId: user.sub,
    summary: balance > 0 ? `Rider closed their own account — ${balance.toLocaleString()} UGX paid out` : "Rider closed their own account",
  });

  return c.json({ ok: true, paidOut: balance });
});

// ---------------------------------------------------------------------------
// Subscription — an admin-optional recurring or one-time-lifetime fee a
// rider pays (to their own mobile money number) before they're matchable
// for jobs. See ./subscription.ts and orders/routes.ts's eligibility
// queries for the actual gate.
// ---------------------------------------------------------------------------

riderRoutes.get("/riders/me/subscription", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const view = await getRiderSubscriptionView(user.sub);
  const paymentsRes = await db.execute({
    sql: "SELECT * FROM rider_subscription_payments WHERE rider_id = ? ORDER BY created_at DESC LIMIT 10",
    args: [user.sub],
  });
  return c.json({ subscription: view, payments: paymentsRes.rows });
});

/**
 * Charges the rider's own mobile money number for the current admin-set
 * subscription amount. "once" mode marks them active forever on success
 * (see nextPaidThrough's lifetime sentinel); "recurring" activates them
 * through one cadence period, after which ../worker.ts's daily Cron sweep
 * takes over renewing them automatically.
 */
riderRoutes.post("/riders/me/subscription/pay", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const settings = await getMonetizationSettings();
  if (!settings.subscriptionEnabled) {
    return c.json({ error: "subscription_not_required", message: "No subscription is currently required" }, 409);
  }
  if (settings.subscriptionAmount <= 0) {
    return c.json({ error: "invalid_amount", message: "Ask an admin to set a subscription amount first" }, 409);
  }

  const riderRes = await db.execute({
    sql: "SELECT momo_msisdn, subscription_status, subscription_paid_through FROM riders WHERE user_id = ?",
    args: [user.sub],
  });
  const rider = riderRes.rows[0] as Row | undefined;
  if (!rider) return c.json({ error: "not_a_rider" }, 404);

  const msisdn = await getRiderChargeNumber(user.sub);
  if (!msisdn) {
    return c.json({ error: "no_mobile_money", message: "Add a mobile money number in your profile first" }, 409);
  }

  const environment = await getPlatformEnvironment();
  const paymentId = newId("rsp");
  try {
    const initiated = await initiateCollection({
      referenceId: paymentId,
      msisdn,
      amount: settings.subscriptionAmount,
      name: user.name,
      narrative: settings.subscriptionMode === "once" ? "Peebee rider lifetime subscription" : "Peebee rider subscription",
      forceMock: environment === "sandbox",
    });
    await db.execute({
      sql: `INSERT INTO rider_subscription_payments (id, rider_id, mode, amount, provider, provider_ref, msisdn, status, period_start, period_end, environment)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', datetime('now'), ?, ?)`,
      args: [
        paymentId,
        user.sub,
        settings.subscriptionMode,
        settings.subscriptionAmount,
        initiated.provider,
        initiated.providerRef,
        msisdn,
        nextPaidThrough(settings),
        environment,
      ],
    });
    return c.json({ paymentId, amount: settings.subscriptionAmount, status: "pending", network: initiated.network }, 201);
  } catch (err) {
    if (err instanceof UnsupportedNetworkError) {
      return c.json({ error: "unsupported_network", message: err.message }, 400);
    }
    console.error("Subscription payment request failed:", err);
    return c.json(
      paymentProviderErrorResponse(err, "Couldn't reach mobile money just now. Please try again."),
      paymentProviderHttpStatus(err),
    );
  }
});

riderRoutes.get("/riders/me/subscription/payments/:id/refresh", requireAuth, requireRole("rider"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const res = await db.execute({
    sql: "SELECT * FROM rider_subscription_payments WHERE id = ? AND rider_id = ?",
    args: [id, user.sub],
  });
  const payment = res.rows[0] as Row | undefined;
  if (!payment) return c.json({ error: "not_found" }, 404);
  if (payment.status !== "pending") return c.json({ payment });

  try {
    const status = await checkPaymentStatus({
      provider: payment.provider as string,
      provider_ref: payment.provider_ref as string | null,
      created_at: payment.created_at as string,
      expectedAmount: Number(payment.amount),
      expectedCurrency: "UGX",
    });
    if (status === "successful") {
      await db.execute({
        sql: "UPDATE rider_subscription_payments SET status = 'successful', updated_at = datetime('now') WHERE id = ?",
        args: [id],
      });
      await db.execute({
        sql: "UPDATE riders SET subscription_status = 'active', subscription_paid_through = ?, updated_at = datetime('now') WHERE user_id = ?",
        args: [payment.period_end as string, user.sub],
      });
    } else if (status === "failed") {
      await db.execute({
        sql: "UPDATE rider_subscription_payments SET status = 'failed', updated_at = datetime('now') WHERE id = ?",
        args: [id],
      });
    }
    const updated = await db.execute({ sql: "SELECT * FROM rider_subscription_payments WHERE id = ?", args: [id] });
    return c.json({ payment: updated.rows[0] });
  } catch (err) {
    console.error("Subscription payment status check failed:", err);
    return c.json(
      { error: "status_check_failed", message: "Couldn't check the payment status just now. Please try again." },
      502,
    );
  }
});

// ---------------------------------------------------------------------------
// Pro subscription — a separate, optional paid tier (see ./pro-subscription.ts)
// unlocking premium features that individually opt into requiring it, distinct
// from the job-activation subscription above. Admin may offer either pricing
// mode or both; when both are on, the rider picks which to buy.
// ---------------------------------------------------------------------------

riderRoutes.get("/riders/me/pro-subscription", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const view = await getRiderProSubscriptionView(user.sub);
  const paymentsRes = await db.execute({
    sql: "SELECT * FROM rider_pro_subscription_payments WHERE rider_id = ? ORDER BY created_at DESC LIMIT 10",
    args: [user.sub],
  });
  return c.json({ subscription: view, payments: paymentsRes.rows });
});

const payProSchema = z.object({ mode: z.enum(["recurring", "once"]).optional() });

riderRoutes.post("/riders/me/pro-subscription/pay", requireAuth, requireRole("rider"), async (c) => {
  const user = c.get("user");
  const settings = await getProSettings();
  if (!settings.enabled) {
    return c.json({ error: "pro_not_available", message: "Pro isn't available right now" }, 409);
  }
  const parsed = payProSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  let mode = parsed.data.mode;
  if (!mode) {
    // Only one mode on offer — no need to make the rider say which.
    if (settings.recurringEnabled && !settings.onetimeEnabled) mode = "recurring";
    else if (settings.onetimeEnabled && !settings.recurringEnabled) mode = "once";
    else return c.json({ error: "mode_required", message: "Choose recurring or one-time" }, 400);
  }
  if (mode === "recurring" && !settings.recurringEnabled) return c.json({ error: "mode_not_available" }, 409);
  if (mode === "once" && !settings.onetimeEnabled) return c.json({ error: "mode_not_available" }, 409);
  const amount = mode === "once" ? settings.onetimeAmount : settings.recurringAmount;
  if (amount <= 0) return c.json({ error: "invalid_amount", message: "Ask an admin to set a Pro price first" }, 409);

  const riderRes = await db.execute({ sql: "SELECT momo_msisdn FROM riders WHERE user_id = ?", args: [user.sub] });
  const rider = riderRes.rows[0] as Row | undefined;
  if (!rider) return c.json({ error: "not_a_rider" }, 404);
  const msisdn = await getRiderChargeNumber(user.sub);
  if (!msisdn) {
    return c.json({ error: "no_mobile_money", message: "Add a mobile money number in your profile first" }, 409);
  }

  const environment = await getPlatformEnvironment();
  const paymentId = newId("rpp");
  try {
    const initiated = await initiateCollection({
      referenceId: paymentId,
      msisdn,
      amount,
      name: user.name,
      narrative: mode === "once" ? "Peebee rider Pro (lifetime)" : "Peebee rider Pro",
      forceMock: environment === "sandbox",
    });
    await db.execute({
      sql: `INSERT INTO rider_pro_subscription_payments (id, rider_id, mode, amount, provider, provider_ref, msisdn, status, period_start, period_end, environment)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', datetime('now'), ?, ?)`,
      args: [
        paymentId,
        user.sub,
        mode,
        amount,
        initiated.provider,
        initiated.providerRef,
        msisdn,
        nextProPaidThrough(mode, settings.recurringCadence),
        environment,
      ],
    });
    return c.json({ paymentId, amount, mode, status: "pending", network: initiated.network }, 201);
  } catch (err) {
    if (err instanceof UnsupportedNetworkError) {
      return c.json({ error: "unsupported_network", message: err.message }, 400);
    }
    console.error("Pro subscription payment request failed:", err);
    return c.json(
      paymentProviderErrorResponse(err, "Couldn't reach mobile money just now. Please try again."),
      paymentProviderHttpStatus(err),
    );
  }
});

riderRoutes.get("/riders/me/pro-subscription/payments/:id/refresh", requireAuth, requireRole("rider"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const res = await db.execute({
    sql: "SELECT * FROM rider_pro_subscription_payments WHERE id = ? AND rider_id = ?",
    args: [id, user.sub],
  });
  const payment = res.rows[0] as Row | undefined;
  if (!payment) return c.json({ error: "not_found" }, 404);
  if (payment.status !== "pending") return c.json({ payment });

  try {
    const status = await checkPaymentStatus({
      provider: payment.provider as string,
      provider_ref: payment.provider_ref as string | null,
      created_at: payment.created_at as string,
      expectedAmount: Number(payment.amount),
      expectedCurrency: "UGX",
    });
    if (status === "successful") {
      await db.execute({
        sql: "UPDATE rider_pro_subscription_payments SET status = 'successful', updated_at = datetime('now') WHERE id = ?",
        args: [id],
      });
      await db.execute({
        sql: "UPDATE riders SET pro_status = 'active', pro_paid_through = ?, pro_mode = ?, updated_at = datetime('now') WHERE user_id = ?",
        args: [payment.period_end as string, payment.mode as string, user.sub],
      });
    } else if (status === "failed") {
      await db.execute({
        sql: "UPDATE rider_pro_subscription_payments SET status = 'failed', updated_at = datetime('now') WHERE id = ?",
        args: [id],
      });
    }
    const updated = await db.execute({ sql: "SELECT * FROM rider_pro_subscription_payments WHERE id = ?", args: [id] });
    return c.json({ payment: updated.rows[0] });
  } catch (err) {
    console.error("Pro subscription payment status check failed:", err);
    return c.json(
      { error: "status_check_failed", message: "Couldn't check the payment status just now. Please try again." },
      502,
    );
  }
});

// ---------------------------------------------------------------------------
// Admin — mock manual KYC/verification (no real document/ID provider yet)
// ---------------------------------------------------------------------------

riderRoutes.get("/admin/riders", requireAuth, requireRole("admin"), requirePermission("riders.view"), async (c) => {
  const requested = c.req.query("environment");
  const viewing = requested === "live" || requested === "sandbox" ? requested : await getPlatformEnvironment();
  const res = await db.execute(
    `SELECT u.id, u.name, u.phone, u.email, u.status, r.*
     FROM riders r JOIN users u ON u.id = r.user_id WHERE ${demoPeopleFilter(viewing, "r.user_id")} ORDER BY r.created_at DESC`,
  );
  return c.json({ riders: res.rows });
});

/** Streams a rider's National ID scan from R2 for manual admin review. Never a public route. */
riderRoutes.get(
  "/admin/riders/:userId/id-document",
  requireAuth,
  requireRole("admin"),
  requirePermission("riders.view"),
  async (c) => {
    const userId = c.req.param("userId") as string;
    const res = await db.execute({ sql: "SELECT national_id_key FROM riders WHERE user_id = ?", args: [userId] });
    const key = res.rows[0]?.national_id_key as string | null | undefined;
    if (!key) return c.json({ error: "not_found" }, 404);

    const bucket = getR2Bucket();
    const object = await bucket.get(key);
    if (!object) return c.json({ error: "not_found" }, 404);

    return new Response(object.body, {
      headers: uploadResponseHeaders(object.httpMetadata?.contentType, "application/octet-stream"),
    });
  },
);

/** A rider's own order visibility range; null puts them back on the admin default. */
riderRoutes.post(
  "/admin/riders/:userId/visibility-range",
  requireAuth,
  requireRole("admin"),
  requirePermission("riders.manage"),
  async (c) => {
    const userId = c.req.param("userId") as string;
    if (!(await hasColumn("riders", "visibility_range_km"))) {
      return c.json({ error: "upgrade_pending", message: "Apply migration 0103 first." }, 503);
    }
    const parsed = z.object({ rangeKm: z.number().min(0).max(1000).nullable() }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const before = (await db.execute({
      sql: "SELECT r.visibility_range_km, u.name FROM riders r JOIN users u ON u.id = r.user_id WHERE r.user_id = ?",
      args: [userId],
    })).rows[0] as Row | undefined;
    if (!before) return c.json({ error: "not_found" }, 404);
    await db.execute({
      sql: "UPDATE riders SET visibility_range_km = ?, updated_at = datetime('now') WHERE user_id = ?",
      args: [parsed.data.rangeKm, userId],
    });
    await logActivity({
      actor: c.get("user"),
      action: "rider.visibility_range",
      entityType: "rider",
      entityId: userId,
      summary: parsed.data.rangeKm == null
        ? `Put rider ${before.name as string} back on the default visibility range`
        : `Set rider ${before.name as string}'s visibility range to ${parsed.data.rangeKm === 0 ? "no limit" : `${parsed.data.rangeKm} km`}`,
      before: { visibilityRangeKm: before.visibility_range_km ?? null },
      after: { visibilityRangeKm: parsed.data.rangeKm },
      ip: clientIp(c),
    });
    return c.json({ ok: true, rangeKm: parsed.data.rangeKm });
  },
);

const verifySchema = z.object({ verified: z.boolean() });

riderRoutes.post(
  "/admin/riders/:userId/verify",
  requireAuth,
  requireRole("admin"),
  requirePermission("riders.verify"),
  async (c) => {
    const userId = c.req.param("userId") as string;
    const user = c.get("user");
    const parsed = verifySchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

    const before = await db.execute({
      sql: `SELECT r.verified, u.name FROM riders r JOIN users u ON u.id = r.user_id WHERE r.user_id = ?`,
      args: [userId],
    });
    const beforeRow = before.rows[0] as Row | undefined;
    if (!beforeRow) return c.json({ error: "not_found" }, 404);

    const result = await db.execute({
      sql: "UPDATE riders SET verified = ?, updated_at = datetime('now') WHERE user_id = ?",
      args: [parsed.data.verified ? 1 : 0, userId],
    });
    if (result.rowsAffected === 0) return c.json({ error: "not_found" }, 404);

    await logActivity({
      actor: user,
      action: "rider.verify",
      entityType: "rider",
      entityId: userId,
      summary: `${parsed.data.verified ? "Verified" : "Un-verified"} rider ${beforeRow.name as string}`,
      before: { verified: beforeRow.verified },
      after: { verified: parsed.data.verified ? 1 : 0 },
      revertible: true,
      ip: clientIp(c),
    });

    const res = await db.execute({ sql: "SELECT * FROM riders WHERE user_id = ?", args: [userId] });
    return c.json({ rider: res.rows[0] });
  },
);
