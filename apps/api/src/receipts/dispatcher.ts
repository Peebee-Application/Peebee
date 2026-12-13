/**
 * Automated transaction receipts across every module.
 *
 * One registry (SOURCES) says, for each kind of money movement, how to read it as a receipt: who paid, how much, for
 * what, and what its status means. Two things feed the dispatcher:
 *   - lifecycle hooks (payment reconciliation, wallet top-ups, service payments, plan checkouts) call scheduleReceipt()
 *     the moment a status changes, so the email goes out right away;
 *   - a background sweep (sweepReceipts, rotating cron lane) reads recently changed rows of every source, which covers
 *     modules without a hook, pending and abandoned checkouts, and anything a hook missed.
 *
 * Guarantees: at most one email per (source_type, source_id, status), enforced by the UNIQUE key of
 * transaction_receipts; never throws into a payment/order flow; sends nothing until migration 0193 is applied, the
 * admin switches allow it, an email provider is configured and the payer has an email address.
 */
import { db } from "../db/client.js";
import { emailIsReady, sendHtmlEmail } from "../lib/email-gateway.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { isD1Overloaded } from "../lib/d1-load.js";
import { keepAliveAfterResponse } from "../wallet/alerts.js";
import { getReceiptConfig, receiptStatusOn, type ReceiptConfig } from "./config.js";
import { parseDbTime, renderReceipt, type ReceiptImage, type ReceiptLine, type ReceiptRoute, type ReceiptStatus } from "./template.js";
import { resolveAddons } from "./addons.js";
import { absoluteImageUrl, routeMapUrl, signedImageUrl } from "./visuals.js";

type Row = Record<string, unknown>;

/** A transaction read as a receipt. */
export type ReceiptRecord = {
  sourceType: string;
  sourceId: string;
  userId: string | null;
  email: string | null;
  name: string | null;
  amount: number;
  module: string;
  title?: string;
  reference: string;
  method: string | null;
  environment: string;
  rawStatus: string;
  createdAt: string;
  updatedAt: string;
  failureCode?: string | null;
  lines?: ReceiptLine[];
  hero?: ReceiptImage | null;
  route?: ReceiptRoute | null;
  /** The raw source row, for enrichment (item pictures, route). */
  meta?: Row;
};

type Source = {
  type: string;
  /** Tables the query reads; a source whose tables are missing is skipped. */
  tables: string[];
  /** SELECT ... with {where} replaced by the id filter or the sweep window. Must alias the main row's id as id. */
  sql: string;
  idExpr: string;
  stampExpr: string;
  toRecord(row: Row): ReceiptRecord;
  /** Raw status → receipt status, or null when this row should not produce a receipt (yet). */
  status(record: ReceiptRecord, config: ReceiptConfig, now: number): ReceiptStatus | null;
};

const str = (v: unknown) => (v == null ? "" : String(v));
const strOrNull = (v: unknown) => (v == null || v === "" ? null : String(v));
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

const METHOD_LABELS: Record<string, string> = {
  wallet: "Peebee wallet", mtn_momo: "MTN Mobile Money", airtel_money: "Airtel Money", mtn: "MTN Mobile Money", airtel: "Airtel Money",
  card: "Card", mobile_money: "Mobile money", flutterwave: "Flutterwave", yo: "Mobile money", corporate_credit: "Corporate credit",
  travel_voucher: "Travel voucher", cash: "Cash",
};
export function methodLabel(raw: unknown): string | null {
  const v = strOrNull(raw);
  if (!v) return null;
  const key = v.replace(/_mock$/, "");
  return METHOD_LABELS[key] ?? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** orders.type is only shopping or parcel; the service is told apart by what the order is linked to. */
export function orderModuleLabel(row: { type?: unknown; is_ride?: unknown; restaurant_id?: unknown; laundry_job_id?: unknown }): string {
  if (Number(row.is_ride) === 1) return "Ride";
  if (row.restaurant_id) return "Food";
  if (row.laundry_job_id) return "Laundry";
  if (str(row.type).toLowerCase() === "parcel") return "Delivery";
  return "Shopping";
}

const ageMinutes = (createdAt: string, now: number) => (now - parseDbTime(createdAt).getTime()) / 60_000;

/** The usual payment lifecycle: successful / failed / pending (or unknown). A provider time-out is an abandoned checkout. */
function paymentLikeStatus(r: ReceiptRecord, config: ReceiptConfig, now: number): ReceiptStatus | null {
  const s = r.rawStatus.toLowerCase();
  if (s === "successful" || s === "settled" || s === "completed" || s === "paid") return "successful";
  if (s === "failed" || s === "declined") return r.failureCode === "timed_out" ? "abandoned" : "unsuccessful";
  if (s === "expired" || s === "abandoned") return "abandoned";
  if (s === "pending" || s === "unknown" || s === "paying") {
    const age = ageMinutes(r.createdAt, now);
    if (age >= config.abandonAfterMinutes) return "abandoned";
    if (age >= config.pendingAfterMinutes) return "pending";
  }
  return null;
}

const successOnly = (ok: string[]) => (r: ReceiptRecord): ReceiptStatus | null => (ok.includes(r.rawStatus.toLowerCase()) ? "successful" : null);

function base(type: string, row: Row, extra: Partial<ReceiptRecord> & { module: string }): ReceiptRecord {
  return {
    sourceType: type,
    sourceId: str(row.id),
    userId: strOrNull(row.user_id),
    email: strOrNull(row.email),
    name: strOrNull(row.name),
    amount: num(row.amount),
    reference: str(row.reference || row.id),
    method: methodLabel(row.method),
    environment: str(row.environment || "live"),
    rawStatus: str(row.raw_status || "successful"),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at || row.created_at),
    failureCode: strOrNull(row.failure_code),
    meta: row,
    ...extra,
  };
}

/** Bundle children mirror their parent payment; the parent carries the receipt. */
const BUNDLE_CHILD = "bundle_child";

export const SOURCES: Source[] = [
  {
    type: "order_payment",
    tables: ["payments", "orders", "users"],
    idExpr: "p.id",
    stampExpr: "p.updated_at",
    sql: `SELECT p.id, o.customer_id AS user_id, COALESCE(u.email, g.email) AS email, COALESCE(u.name, g.name) AS name, p.amount,
            p.status AS raw_status, o.type AS order_type, o.is_ride, o.restaurant_id, o.laundry_job_id, o.id AS reference,
            CASE WHEN p.provider = 'wallet' THEN 'wallet' ELSE COALESCE(p.network, p.provider) END AS method,
            o.environment, p.created_at, p.updated_at, o.delivery_fee, o.destination_area, o.list_id, o.store_id,
            o.pickup_lat, o.pickup_lng, o.destination_lat, o.destination_lng, o.pickup_address, o.pickup_area, o.destination_address, o.distance_km,
            (SELECT po.failure_code FROM provider_operations po WHERE po.business_id = p.id ORDER BY po.created_at DESC LIMIT 1) AS failure_code
          FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN users u ON u.id = o.customer_id
          LEFT JOIN guest_orders g ON g.order_id = o.id
          WHERE p.type = 'collection' AND p.provider != '${BUNDLE_CHILD}' AND {where}`,
    toRecord: (row) => {
      const module = orderModuleLabel({ type: row.order_type, is_ride: row.is_ride, restaurant_id: row.restaurant_id, laundry_job_id: row.laundry_job_id });
      const lines: ReceiptLine[] = [];
      if (num(row.delivery_fee) > 0) lines.push({ label: "Includes delivery fee", amount: num(row.delivery_fee) });
      if (row.destination_area) lines.push({ label: "Destination", value: str(row.destination_area) });
      return base("order_payment", row, { module, title: `${module} order`, lines });
    },
    status: paymentLikeStatus,
  },
  {
    type: "wallet_topup",
    tables: ["wallet_topups", "users"],
    idExpr: "t.id",
    stampExpr: "t.updated_at",
    sql: `SELECT t.id, t.user_id, u.email, u.name, t.amount, t.status AS raw_status, t.id AS reference,
            COALESCE(t.network, t.method, t.provider) AS method, t.environment, t.created_at, t.updated_at, t.cash_credited, t.gateway_fee
          FROM wallet_topups t JOIN users u ON u.id = t.user_id WHERE {where}`,
    toRecord: (row) => {
      const lines: ReceiptLine[] = [];
      if (num(row.gateway_fee) > 0) lines.push({ label: "Gateway fee", amount: num(row.gateway_fee) });
      if (row.cash_credited != null && num(row.cash_credited) > 0) lines.push({ label: "Credited to wallet", amount: num(row.cash_credited) });
      return base("wallet_topup", row, { module: "Wallet top-up", title: "Peebee wallet top-up", lines });
    },
    status: paymentLikeStatus,
  },
  {
    type: "rider_wallet_topup",
    tables: ["rider_wallet_topups", "users"],
    idExpr: "t.id",
    stampExpr: "t.updated_at",
    sql: `SELECT t.id, t.rider_id AS user_id, u.email, u.name, t.amount, t.status AS raw_status, t.id AS reference,
            COALESCE(t.network, t.provider) AS method, t.environment, t.created_at, t.updated_at
          FROM rider_wallet_topups t JOIN users u ON u.id = t.rider_id WHERE {where}`,
    toRecord: (row) => base("rider_wallet_topup", row, { module: "Rider wallet top-up", title: "Rider wallet top-up" }),
    status: paymentLikeStatus,
  },
  {
    type: "service_payment",
    tables: ["service_payments", "service_bookings"],
    idExpr: "sp.id",
    stampExpr: "sp.updated_at",
    sql: `SELECT sp.id, NULL AS user_id, b.customer_email AS email, b.customer_name AS name, sp.amount_ugx AS amount, sp.status AS raw_status,
            COALESCE(b.booking_code, b.id) AS reference, COALESCE(sp.rail, sp.provider) AS method, sp.environment, sp.created_at, sp.updated_at,
            sp.kind, b.scheduled_date, b.scheduled_time, b.service_id, b.business_id
          FROM service_payments sp JOIN service_bookings b ON b.id = sp.booking_id WHERE sp.kind != 'refund' AND {where}`,
    toRecord: (row) => base("service_payment", row, {
      module: "Services booking",
      title: `Booking ${str(row.kind) || "payment"}`,
      lines: row.scheduled_date ? [{ label: "Appointment", value: `${str(row.scheduled_date)} ${str(row.scheduled_time)}`.trim() }] : [],
    }),
    status: paymentLikeStatus,
  },
  {
    type: "rider_subscription",
    tables: ["rider_subscription_payments", "users"],
    idExpr: "s.id",
    stampExpr: "s.updated_at",
    sql: `SELECT s.id, s.rider_id AS user_id, u.email, u.name, s.amount, s.status AS raw_status, s.id AS reference, s.provider AS method,
            s.environment, s.created_at, s.updated_at, s.period_start, s.period_end
          FROM rider_subscription_payments s JOIN users u ON u.id = s.rider_id WHERE {where}`,
    toRecord: (row) => base("rider_subscription", row, { module: "Rider subscription", title: "Rider subscription", lines: periodLines(row) }),
    status: paymentLikeStatus,
  },
  {
    type: "rider_pro_subscription",
    tables: ["rider_pro_subscription_payments", "users"],
    idExpr: "s.id",
    stampExpr: "s.updated_at",
    sql: `SELECT s.id, s.rider_id AS user_id, u.email, u.name, s.amount, s.status AS raw_status, s.id AS reference, s.provider AS method,
            s.environment, s.created_at, s.updated_at, s.period_start, s.period_end
          FROM rider_pro_subscription_payments s JOIN users u ON u.id = s.rider_id WHERE {where}`,
    toRecord: (row) => base("rider_pro_subscription", row, { module: "Rider Pro", title: "Rider Pro subscription", lines: periodLines(row) }),
    status: paymentLikeStatus,
  },
  {
    type: "plan_checkout",
    tables: ["plan_checkouts", "users"],
    idExpr: "pc.id",
    stampExpr: "pc.updated_at",
    sql: `SELECT pc.id, pc.user_id, u.email, u.name, pc.amount, pc.status AS raw_status, COALESCE(pc.reference, pc.id) AS reference, pc.method,
            pc.environment, pc.created_at, pc.updated_at, pc.tier, pc.billing_cycle, pc.list_price, pc.credit, pc.failure, pc.store_id
          FROM plan_checkouts pc JOIN users u ON u.id = pc.user_id WHERE pc.amount > 0 AND {where}`,
    toRecord: (row) => {
      const lines: ReceiptLine[] = [];
      if (num(row.list_price) > 0) lines.push({ label: "Plan price", amount: num(row.list_price) });
      if (num(row.credit) > 0) lines.push({ label: "Credit applied", amount: -num(row.credit) });
      return base("plan_checkout", row, { module: "Store plan", title: `${str(row.tier) || "Store"} plan (${str(row.billing_cycle) || "billing"})`, lines });
    },
    status: (r, config, now) => {
      const s = r.rawStatus;
      if (s === "active" || s === "applied") return "successful";
      if (s === "failed") return "unsuccessful";
      if (s === "cancelled") return "abandoned";
      if (s === "paying" || s === "awaiting_code") return paymentLikeStatus({ ...r, rawStatus: "pending" }, config, now) === "pending" ? "pending" : null;
      return null;
    },
  },
  {
    type: "donation",
    tables: ["donations"],
    idExpr: "d.id",
    stampExpr: "d.updated_at",
    sql: `SELECT d.id, d.donor_id AS user_id, u.email, COALESCE(u.name, d.donor_name) AS name, (d.amount_ugx + COALESCE(d.tip_ugx, 0) + COALESCE(d.fee_ugx, 0)) AS amount,
            d.amount_ugx AS gift, d.tip_ugx, d.fee_ugx, d.status AS raw_status, COALESCE(d.code, d.id) AS reference, COALESCE(d.method, d.provider) AS method,
            d.environment, d.created_at, d.updated_at, d.cause_id
          FROM donations d LEFT JOIN users u ON u.id = d.donor_id WHERE {where}`,
    toRecord: (row) => {
      const lines: ReceiptLine[] = [{ label: "Donation", amount: num(row.gift) }];
      if (num(row.tip_ugx) > 0) lines.push({ label: "Tip", amount: num(row.tip_ugx) });
      if (num(row.fee_ugx) > 0) lines.push({ label: "Fee", amount: num(row.fee_ugx) });
      return base("donation", row, { module: "Give", title: "Donation", lines });
    },
    status: paymentLikeStatus,
  },
  {
    type: "channel_subscription",
    tables: ["channel_subscriptions", "users"],
    // One receipt per paid period: the renewal count is part of the id.
    idExpr: "(cs.id || ':' || COALESCE(cs.renewals, 0))",
    stampExpr: "cs.updated_at",
    sql: `SELECT (cs.id || ':' || COALESCE(cs.renewals, 0)) AS id, cs.user_id, u.email, u.name, cs.price_ugx AS amount, cs.status AS raw_status,
            cs.id AS reference, NULL AS method, cs.environment, cs.created_at, cs.updated_at, cs.period_days, cs.current_period_end, cs.channel_id
          FROM channel_subscriptions cs JOIN users u ON u.id = cs.user_id WHERE cs.price_ugx > 0 AND {where}`,
    toRecord: (row) => base("channel_subscription", row, {
      module: "Channels", title: "Channel subscription",
      lines: row.current_period_end ? [{ label: "Renews or ends", value: str(row.current_period_end).slice(0, 10) }] : [],
    }),
    status: successOnly(["active"]),
  },
  {
    type: "talent_subscription",
    tables: ["talent_subscriptions", "users"],
    idExpr: "ts.id",
    stampExpr: "ts.created_at",
    sql: `SELECT ts.id, ts.user_id, u.email, u.name, ts.price_paid_ugx AS amount, ts.status AS raw_status, ts.id AS reference, NULL AS method,
            ts.environment, ts.created_at, ts.created_at AS updated_at, ts.plan_id
          FROM talent_subscriptions ts JOIN users u ON u.id = ts.user_id WHERE ts.price_paid_ugx > 0 AND {where}`,
    toRecord: (row) => base("talent_subscription", row, { module: "Peebee Hire", title: `Hire plan ${str(row.plan_id)}`.trim() }),
    status: successOnly(["active", "trial", "expired"]),
  },
  {
    type: "learn_purchase",
    tables: ["edu_creator_purchases", "users"],
    idExpr: "ep.id",
    stampExpr: "ep.created_at",
    sql: `SELECT ep.id, ep.buyer_id AS user_id, u.email, u.name, ep.price_ugx AS amount, ep.status AS raw_status, ep.id AS reference,
            CASE WHEN ep.wallet_source IS NOT NULL THEN 'wallet' ELSE NULL END AS method, ep.environment, ep.created_at, ep.created_at AS updated_at, ep.course_id
          FROM edu_creator_purchases ep JOIN users u ON u.id = ep.buyer_id WHERE ep.price_ugx > 0 AND {where}`,
    toRecord: (row) => base("learn_purchase", row, { module: "Peebee Learn", title: "Course purchase" }),
    status: successOnly(["settled", "refunded"]),
  },
  {
    type: "learn_bundle",
    tables: ["edu_bundle_purchases", "users"],
    idExpr: "eb.id",
    stampExpr: "eb.created_at",
    sql: `SELECT eb.id, eb.user_id, u.email, u.name, eb.price_paid_ugx AS amount, 'successful' AS raw_status, eb.id AS reference, NULL AS method,
            eb.environment, eb.created_at, eb.created_at AS updated_at
          FROM edu_bundle_purchases eb JOIN users u ON u.id = eb.user_id WHERE eb.price_paid_ugx > 0 AND {where}`,
    toRecord: (row) => base("learn_bundle", row, { module: "Peebee Learn", title: "Course bundle" }),
    status: successOnly(["successful"]),
  },
  {
    type: "learn_fee",
    tables: ["edu_fee_payments", "users"],
    idExpr: "ef.id",
    stampExpr: "ef.created_at",
    sql: `SELECT ef.id, ef.payer_id AS user_id, u.email, u.name, ef.amount_ugx AS amount, 'successful' AS raw_status, ef.invoice_id AS reference, NULL AS method,
            ef.environment, ef.created_at, ef.created_at AS updated_at
          FROM edu_fee_payments ef JOIN users u ON u.id = ef.payer_id WHERE ef.amount_ugx > 0 AND {where}`,
    toRecord: (row) => base("learn_fee", row, { module: "Peebee Learn", title: "School fees" }),
    status: successOnly(["successful"]),
  },
  {
    type: "learn_subscription",
    tables: ["edu_subscriptions", "users"],
    idExpr: "es.id",
    stampExpr: "es.started_at",
    sql: `SELECT es.id, es.user_id, u.email, u.name, es.price_paid_ugx AS amount, 'successful' AS raw_status, es.id AS reference, NULL AS method,
            es.environment, es.started_at AS created_at, es.started_at AS updated_at, es.expires_at
          FROM edu_subscriptions es JOIN users u ON u.id = es.user_id WHERE es.price_paid_ugx > 0 AND {where}`,
    toRecord: (row) => base("learn_subscription", row, {
      module: "Peebee Learn", title: "Learn subscription",
      lines: row.expires_at ? [{ label: "Valid until", value: str(row.expires_at).slice(0, 10) }] : [],
    }),
    status: successOnly(["successful"]),
  },
];

function periodLines(row: Row): ReceiptLine[] {
  return row.period_start && row.period_end ? [{ label: "Period", value: `${str(row.period_start).slice(0, 10)} to ${str(row.period_end).slice(0, 10)}` }] : [];
}

export const RECEIPT_SOURCE_TYPES = SOURCES.map((s) => s.type);
export type ReceiptSourceType = (typeof SOURCES)[number]["type"];
const sourceByType = (type: string) => SOURCES.find((s) => s.type === type);

async function sourceReady(source: Source): Promise<boolean> {
  for (const t of source.tables) if (!(await hasTable(t))) return false;
  return true;
}

export async function loadReceiptRecord(type: string, id: string): Promise<ReceiptRecord | null> {
  const source = sourceByType(type);
  if (!source || !(await sourceReady(source))) return null;
  const row = (await db.execute({ sql: source.sql.replace("{where}", `${source.idExpr} = ?`), args: [id] })).rows[0] as Row | undefined;
  return row ? source.toRecord(row) : null;
}

export type DispatchOutcome = "sent" | "duplicate" | "disabled" | "not_ready" | "no_email" | "no_provider" | "superseded" | "sandbox" | "failed" | "no_status";

const one = async (sql: string, args: (string | number | null)[]): Promise<Row | undefined> => {
  try { return (await db.execute({ sql, args })).rows[0] as Row | undefined; } catch { return undefined; }
};
const pt = (lat: unknown, lng: unknown) => ({ lat: Number(lat), lng: Number(lng) });
const hasCoords = (lat: unknown, lng: unknown) => lat != null && lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));

/**
 * Pictures and route for one receipt: dish and product photos on order lines, the course cover, the service,
 * campaign, channel or store picture, and the ride or delivery route. Best effort: a missing table, column or image
 * just leaves the picture out.
 */
export async function enrichRecord(record: ReceiptRecord, opts: { images: boolean; routeMap: boolean }): Promise<ReceiptRecord> {
  const m = record.meta ?? {};
  try {
    if (record.sourceType === "order_payment") {
      const isRoute = record.module === "Ride" || record.module === "Delivery";
      if (isRoute) {
        const pickup = str(m.pickup_address || m.pickup_area);
        const dropoff = str(m.destination_address || m.destination_area);
        if (pickup || dropoff) {
          const mapUrl = opts.routeMap && hasCoords(m.pickup_lat, m.pickup_lng) && hasCoords(m.destination_lat, m.destination_lng)
            ? await routeMapUrl(pt(m.pickup_lat, m.pickup_lng), pt(m.destination_lat, m.destination_lng)) : null;
          record.route = { pickup, dropoff, distanceKm: m.distance_km != null ? num(m.distance_km) : null, mapUrl };
          record.lines = (record.lines ?? []).filter((l) => l.label !== "Destination");
        }
      }
      if (m.list_id && record.module !== "Ride") {
        let items: Row[] = [];
        try {
          items = (await db.execute({
            sql: `SELECT li.name, li.quantity, li.unit_price, li.source_menu_item_id, mi.photo_key, sp.image_url
                  FROM list_items li LEFT JOIN menu_items mi ON mi.id = li.source_menu_item_id LEFT JOIN store_products sp ON sp.id = li.source_product_id
                  WHERE li.list_id = ? ORDER BY li.created_at LIMIT 8`,
            args: [str(m.list_id)],
          })).rows as Row[];
        } catch { items = []; }
        const itemLines: ReceiptLine[] = [];
        for (const it of items) {
          const qty = Math.max(1, num(it.quantity) || 1);
          const image = !opts.images ? null
            : it.photo_key && it.source_menu_item_id ? await signedImageUrl("menu_item", str(it.source_menu_item_id))
            : absoluteImageUrl(it.image_url);
          itemLines.push({ label: `${qty} × ${str(it.name) || "Item"}`, ...(num(it.unit_price) > 0 ? { amount: num(it.unit_price) * qty } : { value: "" }), imageUrl: image });
        }
        if (itemLines.length) record.lines = [...itemLines, ...(record.lines ?? [])];
        if (opts.images) {
          const first = itemLines.find((l) => l.imageUrl);
          if (first?.imageUrl) record.hero = { url: first.imageUrl, alt: first.label.replace(/^\d+ × /, "") };
          else if (m.restaurant_id) {
            const r = await one("SELECT name, cover_key, logo_key FROM restaurants WHERE id = ?", [str(m.restaurant_id)]);
            if (r && (r.cover_key || r.logo_key)) record.hero = { url: await signedImageUrl("restaurant_cover", str(m.restaurant_id)), alt: str(r.name) || "Restaurant" };
          } else if (m.store_id) {
            const st = await one("SELECT name, banner_url, logo_url FROM stores WHERE id = ?", [str(m.store_id)]);
            const url = absoluteImageUrl(st?.banner_url) ?? absoluteImageUrl(st?.logo_url);
            if (url) record.hero = { url, alt: str(st?.name) || "Store" };
          }
        }
      }
      return record;
    }
    if (!opts.images) return record;
    if (record.sourceType === "learn_purchase" && m.course_id) {
      const c = await one("SELECT title, cover_key FROM edu_courses WHERE id = ?", [str(m.course_id)]);
      if (c?.title) record.title = str(c.title);
      if (c?.cover_key) record.hero = { url: await signedImageUrl("edu_course", str(m.course_id)), alt: str(c.title) || "Course" };
    } else if (record.sourceType === "service_payment") {
      const o = await one("SELECT title, image_url FROM service_offerings WHERE id = ?", [str(m.service_id)]);
      const b = o?.image_url ? undefined : await one("SELECT name, logo_url, banner_url FROM service_businesses WHERE id = ?", [str(m.business_id)]);
      if (o?.title) record.title = str(o.title);
      const url = absoluteImageUrl(o?.image_url) ?? absoluteImageUrl(b?.banner_url) ?? absoluteImageUrl(b?.logo_url);
      if (url) record.hero = { url, alt: str(o?.title) || "Service" };
    } else if (record.sourceType === "donation" && m.cause_id) {
      const c = await one("SELECT title, cover_url FROM causes WHERE id = ?", [str(m.cause_id)]);
      if (c?.title) record.title = str(c.title);
      const url = absoluteImageUrl(c?.cover_url);
      if (url) record.hero = { url, alt: str(c?.title) || "Campaign" };
    } else if (record.sourceType === "channel_subscription" && m.channel_id) {
      const c = await one("SELECT display_name, banner_url, avatar_url FROM channels WHERE id = ?", [str(m.channel_id)]);
      if (c?.display_name) record.title = `${str(c.display_name)} subscription`;
      const url = absoluteImageUrl(c?.banner_url) ?? absoluteImageUrl(c?.avatar_url);
      if (url) record.hero = { url, alt: str(c?.display_name) || "Channel" };
    } else if (record.sourceType === "plan_checkout" && m.store_id) {
      const st = await one("SELECT name, banner_url, logo_url FROM stores WHERE id = ?", [str(m.store_id)]);
      const url = absoluteImageUrl(st?.banner_url) ?? absoluteImageUrl(st?.logo_url);
      if (url) record.hero = { url, alt: str(st?.name) || "Store" };
    }
  } catch (err) {
    console.warn("receipt enrichment skipped", err);
  }
  return record;
}

let htmlSendCount = 0;
/** Tests read how many emails actually went out. */
export function receiptSendCountForTests(): number { return htmlSendCount; }

const FAILURE_SET: ReceiptStatus[] = ["unsuccessful", "abandoned"];

/** Decide and (maybe) send one receipt. Never throws. */
export async function dispatchReceipt(record: ReceiptRecord, status: ReceiptStatus, configIn?: ReceiptConfig): Promise<DispatchOutcome> {
  try {
    const config = configIn ?? (await getReceiptConfig());
    if (!receiptStatusOn(config, status)) return "disabled";
    if (record.environment === "sandbox" && !config.includeSandbox) return "sandbox";
    if (!(await hasTable("transaction_receipts"))) return "not_ready";
    if (!(await emailIsReady())) return "no_provider";
    const email = record.email && /.+@.+\..+/.test(record.email) ? record.email.trim() : null;
    if (FAILURE_SET.includes(status)) {
      // A transaction ends one way: once it succeeded, or a failure/abandon receipt went out, no second failure email.
      const done = await db.execute({
        sql: "SELECT 1 FROM transaction_receipts WHERE source_type = ? AND source_id = ? AND status IN ('successful', 'unsuccessful', 'abandoned') LIMIT 1",
        args: [record.sourceType, record.sourceId],
      });
      if (done.rows.length) return "superseded";
    }
    const claim = await db.execute({
      sql: `INSERT OR IGNORE INTO transaction_receipts (id, source_type, source_id, status, user_id, email, amount, module, reference, outcome, error)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [newId("rcpt"), record.sourceType, record.sourceId, status, record.userId, email, Math.round(record.amount), record.module, record.reference,
        email ? "sending" : "skipped", email ? null : "no_email"],
    });
    if ((claim.rowsAffected ?? 0) === 0) return "duplicate";
    if (!email) return "no_email";
    await enrichRecord(record, { images: config.images, routeMap: config.routeMap });
    const addons = resolveAddons(config.addons, { module: record.module, status });
    const { subject, html, text } = renderReceipt({
      hero: config.images ? record.hero : null, route: record.route, addons,
      status, amount: record.amount, reference: record.reference, module: record.module, title: record.title, customerName: record.name,
      method: record.method, at: status === "successful" || status === "unsuccessful" ? record.updatedAt || record.createdAt : record.createdAt,
      lines: record.lines, sandbox: record.environment === "sandbox",
    });
    try {
      await sendHtmlEmail(email, subject, html, text);
      htmlSendCount++;
      await mark(record, status, "sent", null);
      return "sent";
    } catch (err) {
      await mark(record, status, "failed", err instanceof Error ? err.message.slice(0, 300) : "send_failed");
      return "failed";
    }
  } catch (err) {
    if (isD1Overloaded(err)) console.warn("receipt skipped: database busy");
    else console.error("receipt dispatch failed", err);
    return "failed";
  }
}

async function mark(record: ReceiptRecord, status: ReceiptStatus, outcome: "sent" | "failed", error: string | null) {
  await db.execute({
    sql: "UPDATE transaction_receipts SET outcome = ?, error = ?, updated_at = datetime('now') WHERE source_type = ? AND source_id = ? AND status = ?",
    args: [outcome, error, record.sourceType, record.sourceId, status],
  }).catch(() => undefined);
}

/** Load a source row and send the receipt its current state calls for (or the forced status). Never throws. */
export async function receiptFor(type: string, id: string, forced?: ReceiptStatus): Promise<DispatchOutcome> {
  try {
    const config = await getReceiptConfig();
    if (!config.enabled) return "disabled";
    if (!(await hasTable("transaction_receipts"))) return "not_ready";
    const record = await loadReceiptRecord(type, id);
    if (!record) return "not_ready";
    const source = sourceByType(type)!;
    const status = forced ?? source.status(record, config, Date.now());
    if (!status) return "no_status";
    return await dispatchReceipt(record, status, config);
  } catch (err) {
    console.error("receipt lookup failed", err);
    return "failed";
  }
}

let pending: Promise<unknown> = Promise.resolve();

/** Fire-and-forget from a lifecycle hook: runs after the response (waitUntil on a Worker), never delays or fails the caller. */
export function scheduleReceipt(type: ReceiptSourceType | string, id: string, forced?: ReceiptStatus): void {
  try {
    const task = receiptFor(type, id, forced);
    pending = Promise.all([pending, task]).catch(() => undefined);
    keepAliveAfterResponse(task);
  } catch (err) {
    console.error("receipt schedule failed", err);
  }
}

/** Tests wait for scheduled receipts. */
export function flushReceipts(): Promise<unknown> {
  return pending;
}

/**
 * Background sweep: recently changed rows of every source. Small by design: one indexed read per source, one bulk
 * duplicate check, and a cap on emails per run. Skips entirely when receipts are off or not set up.
 */
export async function sweepReceipts(opts: { perSource?: number; maxSends?: number } = {}): Promise<{ checked: number; sent: number; skipped: number }> {
  const out = { checked: 0, sent: 0, skipped: 0 };
  const config = await getReceiptConfig();
  if (!config.enabled || !(config.successful || config.pending || config.abandoned || config.unsuccessful)) return out;
  if (!(await hasTable("transaction_receipts")) || !(await emailIsReady())) return out;
  const perSource = opts.perSource ?? 40;
  const maxSends = opts.maxSends ?? 30;
  const now = Date.now();
  for (const source of SOURCES) {
    if (out.sent >= maxSends) break;
    if (!(await sourceReady(source))) continue;
    let rows: Row[];
    try {
      rows = (await db.execute({
        sql: source.sql.replace("{where}", `${source.stampExpr} >= datetime('now', ?)`) + ` ORDER BY ${source.stampExpr} DESC LIMIT ?`,
        args: [`-${config.lookbackHours} hours`, perSource],
      })).rows as Row[];
    } catch (err) {
      if (isD1Overloaded(err)) throw err;
      console.warn(`receipt sweep skipped ${source.type}`, err);
      continue;
    }
    if (!rows.length) continue;
    const records = rows.map((r) => source.toRecord(r));
    const ids = records.map((r) => r.sourceId);
    const existing = new Set(
      ((await db.execute({
        sql: `SELECT source_id, status FROM transaction_receipts WHERE source_type = ? AND source_id IN (${ids.map(() => "?").join(",")})`,
        args: [source.type, ...ids],
      })).rows as Row[]).map((r) => `${str(r.source_id)}\u0000${str(r.status)}`),
    );
    for (const record of records) {
      out.checked++;
      const status = source.status(record, config, now);
      if (!status || !receiptStatusOn(config, status) || existing.has(`${record.sourceId}\u0000${status}`)) { out.skipped++; continue; }
      const result = await dispatchReceipt(record, status, config);
      if (result === "sent") out.sent++;
      else out.skipped++;
      if (out.sent >= maxSends) break;
    }
  }
  return out;
}

/** Admin → recent receipts and 7-day counts. Empty before migration 0193. */
export async function receiptLog(limit = 30): Promise<{ recent: Row[]; counts: Row[] }> {
  if (!(await hasTable("transaction_receipts"))) return { recent: [], counts: [] };
  const [recent, counts] = await Promise.all([
    db.execute({ sql: "SELECT source_type, source_id, status, email, amount, module, reference, outcome, error, created_at FROM transaction_receipts ORDER BY created_at DESC LIMIT ?", args: [limit] }),
    db.execute("SELECT status, outcome, COUNT(*) AS n FROM transaction_receipts WHERE created_at >= datetime('now', '-7 days') GROUP BY status, outcome"),
  ]);
  return { recent: recent.rows as Row[], counts: counts.rows as Row[] };
}
