import { demoPeopleFilter } from "../practice/people.js";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { InArgs } from "@libsql/client";
import { db } from "../db/client.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { peebeeRolePredicate } from "../auth/roles.js";
import { hasTable } from "../lib/schema.js";
import { roleCountSelect } from "./role-count.js";
import { getPlatformEnvironment, type PlatformEnvironment } from "../lib/settings.js";
import { d1BackoffActive, isD1Overloaded, noteD1Overload } from "../lib/d1-load.js";
import { paymentsIntegrationStatus } from "../payments/service.js";
import { getR2Bucket } from "../storage/r2.js";
import { lateFlagsByPayment } from "./recent-failed-payments.js";
import { logActivity, revertActivity } from "./activity.js";
import {
  ADMIN_ROLES,
  ADMIN_ROLE_LABELS,
  ADMIN_ROLE_DESCRIPTIONS,
  hasPermission,
  isAdminRole,
  requirePermission,
  requireSuperAdmin,
} from "./permissions.js";
import { draftInput, getFinancialDraft, saveFinancialDraft } from "./financial-draft.js";
import { getFinancialPreferences, preferencesPatch, saveFinancialPreferences } from "./financial-preferences.js";
import { financialModelDefaults, financialModelPermissions, financialModelSnapshot } from "./financial-model.js";
import { financialInviteRoutes, financialRequestRoutes } from "./financial-guests.js";
import { countSuperAdmins, inviteStaff, listStaff, resetStaffPassword } from "./staff.js";
import { clientIp } from "../lib/ratelimit.js";
import { refundOrderToWallet } from "../wallet/service.js";
import { isVipContract } from "../car/vip-fleet.js";
import { cancelCustomerOrder } from "../orders/time-fees.js";
import { uploadResponseHeaders } from "../storage/r2.js";

export const adminRoutes = new Hono();
// Scoped to /admin/* rather than "*" on purpose. This router is mounted on
// the shared /v1 prefix, so a "*" middleware here applies to every route
// registered after it — which made mount order in app.ts load-bearing, and
// a blanket admin gate landing on someone else's routes is a locked door
// in the wrong doorway. Every route in this file lives under /admin, so
// scoping the guard costs nothing and makes reordering harmless.
adminRoutes.use("/admin/*", requireAuth, requireRole("admin"));

type Row = Record<string, unknown>;

adminRoutes.route("/admin/financial-model/invites", financialInviteRoutes);
adminRoutes.route("/admin/financial-model/requests", financialRequestRoutes);

adminRoutes.get("/admin/financial-model", ...financialModelPermissions, async (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.json(await financialModelSnapshot());
});

adminRoutes.get("/admin/financial-model/draft", ...financialModelPermissions, async (c) => {
  c.header("Cache-Control", "private, no-store");
  const [draft, defaults] = await Promise.all([getFinancialDraft(), financialModelDefaults().catch(error => {
    console.error("Financial model defaults unavailable", error);
    return null;
  })]);
  return c.json({ draft, defaults });
});

adminRoutes.put("/admin/financial-model/draft", ...financialModelPermissions, bodyLimit({ maxSize: 128_000 }), async (c) => {
  c.header("Cache-Control", "private, no-store");
  const input = draftInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "invalid_draft", message: "The forecast draft is invalid or too large." }, 400);
  const actor = c.get("user");
  const draft = await saveFinancialDraft(input.data);
  if (!draft) return c.json({ error: "draft_conflict", message: "Another editor saved the forecast first." }, 409);
  await logActivity({
    actor, action: "financial_model.save", summary: "Saved the shared financial model",
    entityType: "financial_model", entityId: "peebee", after: { revision: draft.revision },
  }).catch(error => console.error("Could not log financial model save", error));
  return c.json({ draft });
});

adminRoutes.get("/admin/financial-model/preferences", ...financialModelPermissions, async c => {
  c.header("Cache-Control", "private, no-store");
  return c.json({ preferences: await getFinancialPreferences(c.get("user").sub) });
});

adminRoutes.put("/admin/financial-model/preferences", ...financialModelPermissions, bodyLimit({ maxSize: 2048 }), async c => {
  c.header("Cache-Control", "private, no-store");
  const parsed = preferencesPatch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_preferences", message: "Invalid financial model preferences." }, 400);
  await saveFinancialPreferences(c.get("user").sub, parsed.data);
  return c.json({ ok: true });
});

const previewPermissions = { riders: "riders.view", customers: "customers.view", restaurants: "restaurants.view", merchants: "merchants.view" } as const;
adminRoutes.get("/admin/people/:kind/:id/photo", async (c, next) => {
  const kind = c.req.param("kind") as keyof typeof previewPermissions;
  if (!Object.hasOwn(previewPermissions,kind)) return c.json({error:"not_found"},404);
  return requirePermission(previewPermissions[kind])(c, next);
}, async (c) => {
  const kind = c.req.param("kind"), id = c.req.param("id");
  const queries: Record<string,string> = {
    riders: "SELECT profile_photo_key AS photo FROM riders WHERE user_id=?",
    customers: "SELECT profile_photo_key AS photo FROM users WHERE id=? AND role='customer'",
    restaurants: "SELECT COALESCE(r.logo_key,r.cover_key,u.profile_photo_key) AS photo FROM restaurants r JOIN users u ON u.id=r.owner_id WHERE r.id=?",
    merchants: "SELECT u.profile_photo_key AS photo FROM merchant_members m JOIN users u ON u.id=m.user_id WHERE m.merchant_id=? AND m.role='owner' ORDER BY m.created_at LIMIT 1",
  };
  const result = await db.execute({sql:queries[kind],args:[id]});
  const key=result.rows[0]?.photo;
  if (!key) return c.json({error:"not_found"},404);
  const object=await getR2Bucket().get(String(key));
  if (!object) return c.json({error:"not_found"},404);
  return new Response(object.body,{headers:{...uploadResponseHeaders(object.httpMetadata?.contentType,"image/jpeg"),"Cache-Control":"private, no-store"}});
});

adminRoutes.get("/admin/restaurants/:id", requirePermission("restaurants.view"), async (c) => {
  const result=await db.execute({sql:"SELECT r.*,u.name AS owner_name,u.phone AS owner_phone,u.email AS owner_email FROM restaurants r JOIN users u ON u.id=r.owner_id WHERE r.id=?",args:[String(c.req.param("id"))]});
  if (!result.rows[0]) return c.json({error:"not_found"},404);
  return c.json({restaurant:result.rows[0]});
});

// ---------------------------------------------------------------------------
// Platform overview
// ---------------------------------------------------------------------------

/** Every order/payment figure here is scoped to one environment — defaults
 * to whichever is currently active platform-wide, overridable with
 * ?environment=live|sandbox so an admin can check sandbox test activity
 * without flipping the live toggle just to look. */
function resolveViewEnvironment(c: { req: { query(name: string): string | undefined } }, active: PlatformEnvironment): PlatformEnvironment {
  const requested = c.req.query("environment");
  return requested === "live" || requested === "sandbox" ? requested : active;
}

/** The overview polls these two reads. Remembering the answer for a short
 * while keeps a second tab, and a client that still polls quickly, off D1.
 * Tests read straight through so a fixture change shows up at once. */
const OVERVIEW_CACHE_MS = process.env.NODE_TEST_CONTEXT ? 0 : 45_000;
const overviewCache = new Map<string, { at: number; body: unknown }>();

function readOverviewCache(key: string): unknown | undefined {
  if (OVERVIEW_CACHE_MS <= 0) return undefined;
  const hit = overviewCache.get(key);
  if (!hit || Date.now() - hit.at >= OVERVIEW_CACHE_MS) return undefined;
  return hit.body;
}

function writeOverviewCache(key: string, body: unknown): void {
  if (OVERVIEW_CACHE_MS <= 0) return;
  overviewCache.set(key, { at: Date.now(), body });
}

function databaseBusy(c: { json: (body: unknown, status?: number) => Response }): Response {
  return c.json({ error: "overloaded", message: "The database is busy. Try again in a minute." }, 503);
}

adminRoutes.get("/admin/stats", requirePermission("stats.view"), async (c) => {
  if (d1BackoffActive()) return databaseBusy(c);
  try {
  const environment = resolveViewEnvironment(c, await getPlatformEnvironment());
  const cached = readOverviewCache(`stats:${environment}`);
  if (cached) return c.json(cached);
  const demo = demoPeopleFilter(environment, "u.id");
  const rolesReady = await hasTable("user_roles");
  const [users, riders, restaurants, ordersByStage, paymentsByStatus, settled] = await Promise.all([
    db.execute(
      `${roleCountSelect("customer", demo, rolesReady)}
       UNION ALL
       ${roleCountSelect("rider", demo, rolesReady)}`,
    ),
    db.execute(
      `SELECT
         SUM(CASE WHEN verified = 1 THEN 1 ELSE 0 END) as verified,
         SUM(CASE WHEN is_online = 1 THEN 1 ELSE 0 END) as online
       FROM riders WHERE ${demoPeopleFilter(environment, "user_id")}`,
    ),
    db.execute(`SELECT COUNT(*) as n FROM restaurants WHERE ${demoPeopleFilter(environment, "id")}`),
    db.execute({ sql: `SELECT stage, COUNT(*) as n FROM orders WHERE environment = ? GROUP BY stage`, args: [environment] }),
    db.execute({
      sql: `SELECT p.status, COUNT(*) as n FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.environment = ? GROUP BY p.status`,
      args: [environment],
    }),
    db.execute({
      sql: `SELECT COALESCE(SUM(final_total), 0) as total FROM orders WHERE stage = 'Settle' AND environment = ?`,
      args: [environment],
    }),
  ]);

  const usersByRole: Record<string, number> = { customer: 0, rider: 0 };
  for (const row of users.rows as Row[]) {
    usersByRole[row.role as string] = row.n as number;
  }
  const riderCounts = (riders.rows[0] as Row) ?? { verified: 0, online: 0 };
  const stageCounts: Record<string, number> = {};
  for (const row of ordersByStage.rows as Row[]) {
    stageCounts[row.stage as string] = row.n as number;
  }
  const paymentCounts: Record<string, number> = { pending: 0, successful: 0, failed: 0 };
  for (const row of paymentsByStatus.rows as Row[]) {
    paymentCounts[row.status as string] = row.n as number;
  }

  const body = {
    stats: {
      totalCustomers: usersByRole.customer ?? 0,
      totalRiders: usersByRole.rider ?? 0,
      totalRestaurants: Number((restaurants.rows[0] as Row)?.n ?? 0),
      verifiedRiders: Number(riderCounts.verified ?? 0),
      onlineRiders: Number(riderCounts.online ?? 0),
      ordersByStage: stageCounts,
      paymentsByStatus: paymentCounts,
      settledGmv: Number((settled.rows[0] as Row)?.total ?? 0),
    },
  };
  writeOverviewCache(`stats:${environment}`, body);
  return c.json(body);
  } catch (error) {
    if (!isD1Overloaded(error)) throw error;
    noteD1Overload();
    return databaseBusy(c);
  }
});

type OverviewRange = "today" | "week" | "month" | "all";

function overviewRangeStartIso(range: OverviewRange): string | null {
  const now = new Date();
  if (range === "today") return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  if (range === "week") return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  if (range === "month") return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  return null;
}

const ORDER_MODULES = ["parcel", "shopping", "ride", "food"] as const;

/**
 * Orders and platform take broken down by module (parcel / shopping / ride
 * / food) and by order-value vs profit, for the Overview dashboard. Profit
 * is the sum of the fee-breakdown columns locked in at Fund time (see
 * order_fees / apps/api/src/orders/routes.ts POST /orders/:id/fund) — cash
 * (float-rail) orders don't get an order_fees row since their platform cut
 * is deducted from the rider's wallet at Settle instead, so cash-order
 * profit isn't reflected here yet.
 */
adminRoutes.get("/admin/stats/orders", requirePermission("stats.view"), async (c) => {
  const environment = resolveViewEnvironment(c, await getPlatformEnvironment());
  const range = (c.req.query("range") as OverviewRange) ?? "all";
  const since = overviewRangeStartIso(range);

  const res = await db.execute({
    sql: `SELECT
            CASE
              WHEN o.restaurant_id IS NOT NULL THEN 'food'
              WHEN o.is_ride = 1 THEN 'ride'
              WHEN o.type = 'shopping' THEN 'shopping'
              ELSE 'parcel'
            END as module,
            COUNT(*) as order_count,
            COALESCE(SUM(o.final_total), 0) as revenue,
            COALESCE(SUM(
              COALESCE(f.service_fee, 0) + COALESCE(f.processing_fee_customer, 0) +
              COALESCE(f.processing_fee_rider, 0) + COALESCE(f.delivery_commission, 0)
            ), 0) as profit
          FROM orders o
          LEFT JOIN order_fees f ON f.order_id = o.id
          WHERE o.environment = ?${since ? " AND o.created_at >= ?" : ""}
          GROUP BY module`,
    args: since ? [environment, since] : [environment],
  });

  const modules: Record<string, { orderCount: number; revenue: number; profit: number }> = {};
  for (const m of ORDER_MODULES) modules[m] = { orderCount: 0, revenue: 0, profit: 0 };
  let totalOrderCount = 0;
  let totalRevenue = 0;
  let totalProfit = 0;
  for (const row of res.rows as Row[]) {
    const key = row.module as string;
    const entry = { orderCount: Number(row.order_count), revenue: Number(row.revenue), profit: Number(row.profit) };
    modules[key] = entry;
    totalOrderCount += entry.orderCount;
    totalRevenue += entry.revenue;
    totalProfit += entry.profit;
  }

  return c.json({
    range,
    totals: { orderCount: totalOrderCount, revenue: totalRevenue, profit: totalProfit },
    modules,
  });
});

adminRoutes.get("/admin/integrations", requirePermission("integrations.view"), async (c) => {
  if (d1BackoffActive()) return databaseBusy(c);
  try {
    const environment = await getPlatformEnvironment();
    const cached = readOverviewCache(`integrations:${environment}`);
    if (cached) return c.json(cached);

    let storageConfigured = true;
    try {
      getR2Bucket();
    } catch {
      storageConfigured = false;
    }

    // Ten newest failed payments in this environment. The late-watch flag is a
    // second query for those ids only, so provider_operations is read once
    // instead of once per payment. That table has no index on
    // (business_type, business_id).
    const failed = await db.execute({
      sql: `SELECT p.id, p.order_id, p.type, p.amount, p.currency, p.msisdn, p.created_at
            FROM payments p
            WHERE p.status = 'failed'
              AND EXISTS (SELECT 1 FROM orders o WHERE o.id = p.order_id AND o.environment = ?)
            ORDER BY p.created_at DESC
            LIMIT 10`,
      args: [environment],
    });
    const ids = failed.rows.map((row) => String((row as Row).id));
    const flags = new Map<string, "watching" | "credited" | null>();
    if (ids.length > 0) {
      const ops = await db.execute({
        sql: `SELECT business_id, failure_code, status, created_at
              FROM provider_operations
              WHERE business_type = 'payment' AND business_id IN (${ids.map(() => "?").join(",")})`,
        args: ids,
      });
      for (const [id, flag] of lateFlagsByPayment(ops.rows as Row[])) flags.set(id, flag);
    }

    const body = {
      integrations: {
        mobileMoney: await paymentsIntegrationStatus(),
        storage: { configured: storageConfigured },
      },
      recentFailedPayments: failed.rows.map((row) => ({ ...(row as Row), late: flags.get(String((row as Row).id)) ?? null })),
    };
    writeOverviewCache(`integrations:${environment}`, body);
    return c.json(body);
  } catch (error) {
    if (!isD1Overloaded(error)) throw error;
    noteD1Overload();
    return databaseBusy(c);
  }
});

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

adminRoutes.get("/admin/customers", requirePermission("customers.view"), async (c) => {
  const q = c.req.query("q")?.trim();
  const environment = resolveViewEnvironment(c, await getPlatformEnvironment());
  const customerRole = await peebeeRolePredicate("u", "customer");
  // City has no dedicated column on a customer account — approximated from
  // their most recent order's pickup point, the closest thing to "where
  // this customer actually is" that already exists in the schema.
  const citySubquery = `(SELECT o.pickup_area FROM orders o WHERE o.customer_id = u.id AND o.environment = ? ORDER BY o.created_at DESC LIMIT 1) as city`;
  // Pick the 100 accounts first. The order count and city lookup then run
  // only for those rows, not once per user before the limit.
  const accountSql = `SELECT id, name, phone, email, status, created_at, profile_photo_key, phone_verified_at, email_verified_at
    FROM users u WHERE ${customerRole} AND ${demoPeopleFilter(environment, "u.id")}`;
  const res = await db.execute(
    q
      ? {
          sql: `SELECT u.id, u.name, u.phone, u.email, u.status, u.created_at, u.profile_photo_key, u.phone_verified_at, u.email_verified_at,
                  (SELECT COUNT(*) FROM orders WHERE customer_id = u.id AND environment = ?) as order_count,
                  ${citySubquery}
                FROM (${accountSql} AND (u.name LIKE ? OR u.phone LIKE ?) ORDER BY u.created_at DESC LIMIT 100) u`,
          args: [environment, environment, `%${q}%`, `%${q}%`],
        }
      : {
          sql: `SELECT u.id, u.name, u.phone, u.email, u.status, u.created_at, u.profile_photo_key, u.phone_verified_at, u.email_verified_at,
             (SELECT COUNT(*) FROM orders WHERE customer_id = u.id AND environment = ?) as order_count,
             ${citySubquery}
           FROM (${accountSql} ORDER BY u.created_at DESC LIMIT 100) u`,
          args: [environment, environment],
        },
  );
  return c.json({ customers: res.rows });
});

adminRoutes.get("/admin/customers/:id", requirePermission("customers.view"), async (c) => {
  const id = c.req.param("id") as string;
  const environment = resolveViewEnvironment(c, await getPlatformEnvironment());
  const customerRole = await peebeeRolePredicate("u", "customer");
  const userRes = await db.execute({
    sql: `SELECT u.id, u.name, u.phone, u.email, u.status, u.created_at, u.profile_photo_key, u.phone_verified_at, u.email_verified_at, u.default_matching_mode FROM users u WHERE u.id = ? AND ${customerRole}`,
    args: [id],
  });
  const customer = userRes.rows[0];
  if (!customer) return c.json({ error: "not_found" }, 404);

  const ordersRes = await db.execute({
    sql: `SELECT o.*, u.name as rider_name FROM orders o
          LEFT JOIN users u ON u.id = o.rider_id
          WHERE o.customer_id = ? AND o.environment = ? ORDER BY o.updated_at DESC`,
    args: [id, environment],
  });

  return c.json({ customer, orders: ordersRes.rows });
});

/**
 * Refunds an order's collected payment(s) back to the customer's wallet —
 * the standing mechanism for "refunds return to the wallet" without a
 * full self-service cancellation flow, which this app doesn't have yet.
 * Refunds at most what was actually collected, and only once per order.
 */
adminRoutes.post("/admin/orders/:id/refund-to-wallet", requirePermission("payments.manage"), async (c) => {
  const id = c.req.param("id") as string;
  const admin = c.get("user");

  const orderRes = await db.execute({ sql: "SELECT * FROM orders WHERE id = ?", args: [id] });
  const order = orderRes.rows[0] as Record<string, unknown> | undefined;
  if (!order) return c.json({ error: "not_found" }, 404);

  if (order.is_ride && await isVipContract(id, String(order.environment))) {
    if (order.environment !== await getPlatformEnvironment()) return c.json({ error: "not_found" }, 404);
    if (!["Create", "Match", "Fund", "Shop", "Deliver", "Arrived", "Cancelled"].includes(String(order.stage))) {
      return c.json({ error: "vip_refund_review_required", message: "Review delivered VIP service and unused hire in Car operations before making a financial correction." }, 409);
    }
    const resolved = await cancelCustomerOrder(order, admin.sub, 0, { waiveFee: true, eventNote: "Finance cancelled VIP booking and returned eligible funds" });
    if (resolved.error) return c.json({ error: "vip_refund_review_required", message: resolved.error }, 409);
    const refund = (await db.execute({
      sql: "SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE order_id=? AND type='refund' AND status='successful'",
      args: [id],
    })).rows[0];
    return c.json({ ok: true, refunded: Number(refund?.total ?? 0) });
  }

  const result = await refundOrderToWallet({
    orderId: id,
    customerId: order.customer_id as string,
    actorId: admin.sub,
    environment: order.environment === "sandbox" ? "sandbox" : "live",
    note: `Refunded by ${admin.name || "an admin"}`,
  });
  if ("error" in result) {
    const message = result.error === "already_refunded" ? "This order has already been fully refunded" : "Nothing was collected on this order to refund";
    return c.json({ error: result.error, message }, 409);
  }

  await logActivity({
    actor: { sub: admin.sub, name: admin.name, adminRole: isAdminRole(admin.adminRole) ? admin.adminRole : null },
    action: "payments.refund_to_wallet",
    entityType: "order",
    entityId: id,
    summary: `Refunded UGX ${result.refunded.toLocaleString()} to the customer's wallet`,
    ip: clientIp(c),
  });

  return c.json({ ok: true, refunded: result.refunded });
});

// ---------------------------------------------------------------------------
// Orders (platform-wide, read only)
// ---------------------------------------------------------------------------

adminRoutes.get("/admin/orders", requirePermission("orders.view"), async (c) => {
  const stage = c.req.query("stage")?.trim();
  const type = c.req.query("type")?.trim();
  const limit = Math.max(1, Math.min(Number(c.req.query("limit") ?? "30") || 30, 100));
  const environment = resolveViewEnvironment(c, await getPlatformEnvironment());

  const conditions: string[] = ["o.environment = ?"];
  const args: (string | number)[] = [environment];
  if (stage) {
    conditions.push("o.stage = ?");
    args.push(stage);
  }
  if (type) {
    conditions.push("o.type = ?");
    args.push(type);
  }
  const where = `WHERE ${conditions.join(" AND ")}`;
  args.push(limit);

  const res = await db.execute({
    sql: `SELECT o.*, c.name as customer_name, r.name as rider_name FROM orders o
          LEFT JOIN users c ON c.id = o.customer_id
          LEFT JOIN users r ON r.id = o.rider_id
          ${where}
          ORDER BY o.updated_at DESC LIMIT ?`,
    args: args as unknown as InArgs,
  });
  return c.json({ orders: res.rows });
});

// ---------------------------------------------------------------------------
// Account status (suspend / reactivate riders or customers)
// ---------------------------------------------------------------------------

const statusSchema = z.object({ status: z.enum(["active", "suspended"]) });

adminRoutes.post("/admin/users/:id/status", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = statusSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const existing = await db.execute({ sql: "SELECT id, name, role, status FROM users WHERE id = ?", args: [id] });
  const row = existing.rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.role === "admin") {
    return c.json(
      { error: "cannot_manage_admin", message: "Use /admin/staff to manage staff accounts" },
      400,
    );
  }
  // Which permission applies depends on who's being suspended — a
  // Customer Manager can't touch a rider's account and vice versa, so this
  // has to check the target's own role rather than a single fixed
  // permission for the whole route.
  const permission = row.role === "rider" ? "riders.manage" : "customers.manage";
  if (!hasPermission(user.adminRole, permission)) {
    return c.json({ error: "forbidden", message: "Your role doesn't include this action." }, 403);
  }

  // Suspending has to end sessions that already exist, not just block the
  // next login — otherwise someone signed in on their phone keeps working
  // normally for the rest of the token's life. requireAuth checks status on
  // every request, and sessions_valid_from covers the reinstate-then-suspend
  // case where an old token would otherwise come back to life.
  await db.execute({
    sql: `UPDATE users
          SET status = ?,
              sessions_valid_from = CASE WHEN ? = 'suspended' THEN datetime('now') ELSE sessions_valid_from END,
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [parsed.data.status, parsed.data.status, id],
  });
  const res = await db.execute({
    sql: "SELECT id, name, phone, email, role, status FROM users WHERE id = ?",
    args: [id],
  });

  await logActivity({
    actor: user,
    action: "user.status",
    entityType: row.role as string,
    entityId: id,
    summary: `${parsed.data.status === "suspended" ? "Suspended" : "Reactivated"} ${row.role} ${row.name as string}`,
    before: { status: row.status },
    after: { status: parsed.data.status },
    revertible: true,
    ip: clientIp(c),
  });

  return c.json({ user: res.rows[0] });
});

// ---------------------------------------------------------------------------
// Staff accounts — invite, list, change role/status, reset password.
// Super Admin only: this is the one thing no other role gets a permission
// for, so it's checked directly rather than through hasPermission.
// ---------------------------------------------------------------------------

adminRoutes.get("/admin/staff", requireSuperAdmin(), async (c) => {
  return c.json({ staff: await listStaff() });
});

const inviteStaffSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email().max(160),
  phone: z.string().min(6).max(20).optional(),
  adminRole: z.enum(ADMIN_ROLES),
});

adminRoutes.post("/admin/staff", requireSuperAdmin(), async (c) => {
  const user = c.get("user");
  const parsed = inviteStaffSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const result = await inviteStaff({ ...parsed.data, invitedBy: user.sub });
  if (!result.ok) {
    return c.json({ error: result.error }, 409);
  }

  await logActivity({
    actor: user,
    action: "staff.invite",
    entityType: "user",
    entityId: result.user.id as string,
    summary: `Invited ${parsed.data.name} as ${ADMIN_ROLE_LABELS[parsed.data.adminRole]}`,
    after: { adminRole: parsed.data.adminRole, email: parsed.data.email },
    ip: clientIp(c),
  });

  const emailFailed = "_emailFailed" in result.user;
  return c.json(
    {
      staff: result.user,
      ...(emailFailed
        ? {
            emailFailed: true,
            tempPassword: (result.user as Row)._tempPassword,
            message: "The invite email failed to send — share this temporary password with them another way.",
          }
        : {}),
    },
    201,
  );
});

const changeRoleSchema = z.object({ adminRole: z.enum(ADMIN_ROLES) });

adminRoutes.post("/admin/staff/:id/role", requireSuperAdmin(), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = changeRoleSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const existing = await db.execute({
    sql: "SELECT id, name, admin_role FROM users WHERE id = ? AND role = 'admin'",
    args: [id],
  });
  const row = existing.rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);

  // Never let the platform end up with zero active Super Admins — that's a
  // lockout nobody inside the system could undo.
  if (row.admin_role === "super_admin" && parsed.data.adminRole !== "super_admin") {
    const remaining = await countSuperAdmins(id);
    if (remaining === 0) {
      return c.json(
        { error: "last_super_admin", message: "At least one active Super Admin must remain." },
        400,
      );
    }
  }

  await db.execute({
    sql: "UPDATE users SET admin_role = ?, sessions_valid_from = datetime('now'), updated_at = datetime('now') WHERE id = ?",
    args: [parsed.data.adminRole, id],
  });

  await logActivity({
    actor: user,
    action: "staff.role_change",
    entityType: "user",
    entityId: id,
    summary: `Changed ${row.name as string}'s role from ${ADMIN_ROLE_LABELS[row.admin_role as keyof typeof ADMIN_ROLE_LABELS]} to ${ADMIN_ROLE_LABELS[parsed.data.adminRole]}`,
    before: { adminRole: row.admin_role },
    after: { adminRole: parsed.data.adminRole },
    revertible: true,
    ip: clientIp(c),
  });

  return c.json({ ok: true });
});

adminRoutes.post("/admin/staff/:id/status", requireSuperAdmin(), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = statusSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  if (id === user.sub) {
    return c.json({ error: "cannot_manage_self", message: "You can't change your own status here." }, 400);
  }

  const existing = await db.execute({
    sql: "SELECT id, name, status, admin_role FROM users WHERE id = ? AND role = 'admin'",
    args: [id],
  });
  const row = existing.rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);

  if (parsed.data.status === "suspended" && row.admin_role === "super_admin") {
    const remaining = await countSuperAdmins(id);
    if (remaining === 0) {
      return c.json(
        { error: "last_super_admin", message: "At least one active Super Admin must remain." },
        400,
      );
    }
  }

  await db.execute({
    sql: `UPDATE users
          SET status = ?,
              sessions_valid_from = CASE WHEN ? = 'suspended' THEN datetime('now') ELSE sessions_valid_from END,
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [parsed.data.status, parsed.data.status, id],
  });

  await logActivity({
    actor: user,
    action: "staff.status",
    entityType: "user",
    entityId: id,
    summary: `${parsed.data.status === "suspended" ? "Suspended" : "Reactivated"} staff member ${row.name as string}`,
    before: { status: row.status },
    after: { status: parsed.data.status },
    revertible: true,
    ip: clientIp(c),
  });

  return c.json({ ok: true });
});

adminRoutes.post("/admin/staff/:id/reset-password", requireSuperAdmin(), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const result = await resetStaffPassword(id);
  if (!result.ok) return c.json({ error: result.error }, 404);

  await logActivity({
    actor: user,
    action: "staff.reset_password",
    entityType: "user",
    entityId: id,
    summary: `Reset password for staff member`,
    ip: clientIp(c),
  });

  return c.json(
    result.emailed
      ? { ok: true, emailed: true }
      : { ok: true, emailed: false, tempPassword: result.tempPassword, message: "No email on file — share this temporary password another way." },
  );
});

adminRoutes.get("/admin/staff/roles", requireSuperAdmin(), (c) => {
  return c.json({
    roles: ADMIN_ROLES.map((role) => ({ role, label: ADMIN_ROLE_LABELS[role], description: ADMIN_ROLE_DESCRIPTIONS[role] })),
  });
});

// ---------------------------------------------------------------------------
// Activity log
// ---------------------------------------------------------------------------

adminRoutes.get("/admin/activity", requirePermission("activity_log.view"), async (c) => {
  const limit = Math.max(1, Math.min(Number(c.req.query("limit") ?? "50") || 50, 200));
  const before = c.req.query("before")?.trim();

  const res = await db.execute(
    before
      ? {
          sql: `SELECT * FROM admin_activity_log WHERE created_at < ? ORDER BY created_at DESC LIMIT ?`,
          args: [before, limit],
        }
      : { sql: `SELECT * FROM admin_activity_log ORDER BY created_at DESC LIMIT ?`, args: [limit] },
  );
  return c.json({ entries: res.rows });
});

adminRoutes.post("/admin/activity/:id/revert", requireSuperAdmin(), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const result = await revertActivity(id, user);
  if (!result.ok) {
    const messages: Record<string, string> = {
      not_found: "That log entry doesn't exist.",
      not_revertible: "This action can't be reverted.",
      already_reverted: "This action has already been reverted.",
      no_handler: "This action type doesn't support reverting yet.",
    };
    return c.json({ error: result.error, message: messages[result.error] }, 400);
  }
  return c.json({ ok: true });
});
