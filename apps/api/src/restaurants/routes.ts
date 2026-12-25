import { patchSchema } from "../lib/patch-schema.js";
/**
 * Restaurant accounts — Phase 1 of food ordering (see project discussion:
 * restaurants self-manage their own menu/orders/payouts, in later phases).
 * This phase is just the business record and the admin directory.
 *
 * Not yet a first-class users.role value — see
 * ../db/migrations/0032_restaurants.sql for why. A restaurant owner is a
 * normal customer-role account that also owns a row in `restaurants`;
 * every route here checks that ownership directly (via owner_id) rather
 * than a role claim.
 */

import { demoPeopleFilter } from "../practice/people.js";
import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { isAdminRole, requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch } from "../db/client.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { merchantBusinessStatements } from "../merchants/service.js";
import { merchantCodeFor } from "../lib/profile-codes.js";
import { clientIp } from "../lib/ratelimit.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { ownedRestaurantRows } from "./ownership.js";
import { reconcileFoodHours } from "./hours.js";
import { isColourScene } from "@peebee/shared";

export const restaurantRoutes = new Hono();

type Row = Record<string, unknown>;

const timeOfDay = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM (24-hour)");

const profileSchema = z.object({
  businessType: z.enum(["restaurant", "kitchen", "street_food", "bakery", "juices"]).optional(),
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
  cuisine: z.string().max(120).optional(),
  phone: z.string().min(6).max(20).optional(),
  address: z.string().max(240).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  // Scheduled opening hours, "HH:MM" local time. Both null/omitted means no
  // schedule — is_open below is a pure manual toggle in that case.
  openTime: timeOfDay.nullable().optional(),
  closeTime: timeOfDay.nullable().optional(),
  premisePrivacy: z.enum(["public_storefront", "private_home"]).optional(),
  coarseArea: z.string().max(120).optional(),
});

/**
 * Registers a restaurant business for the signed-in account — one per
 * owner for now (a person running multiple restaurants isn't supported
 * yet). Starts `pending_approval`, invisible to customers until an admin
 * approves it, same shape as rider verification.
 */
restaurantRoutes.post("/restaurants/apply", requireAuth, requireRole("customer"), async (c) => {
  const user = c.get("user");
  const parsed = profileSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;

  const existing = await db.execute({ sql: "SELECT id FROM restaurants WHERE owner_id = ?", args: [user.sub] });
  if (existing.rows.length > 0) {
    return c.json({ error: "already_registered", message: "You've already registered a restaurant" }, 409);
  }

  const id = newId("rst");
  const environment = await getPlatformEnvironment();
  const hasType = await hasColumn("restaurants", "business_type");
  if (!hasType && d.businessType && d.businessType !== "restaurant") return c.json({error:"food_categories_unavailable", message:"Food categories are being enabled. Please try again shortly."}, 503);
  const canLinkMerchant = await hasTable("merchants") && await hasTable("merchant_outlets")
    && await hasColumn("restaurants", "merchant_id") && await hasColumn("restaurants", "outlet_id");
  const business = canLinkMerchant ? merchantBusinessStatements({
    ownerId: user.sub,
    legalName: d.name,
    displayName: d.name,
    businessKind: "business",
    categoryId: "mcat_restaurant",
    outletName: d.name,
    phone: d.phone,
    address: d.address,
    lat: d.lat,
    lng: d.lng,
    environment,
  }) : null;
  const restaurantInsert = {
    sql: `INSERT INTO restaurants (id, owner_id, name, description, cuisine, phone, address, lat, lng, open_time, close_time, environment${hasType ? ", business_type" : ""}${canLinkMerchant ? ", merchant_id, outlet_id" : ""})
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${hasType ? ", ?" : ""}${canLinkMerchant ? ", ?, ?" : ""})`,
    args: [
      id,
      user.sub,
      d.name,
      d.description ?? null,
      d.cuisine ?? null,
      d.phone ?? null,
      d.address ?? null,
      d.lat ?? null,
      d.lng ?? null,
      d.openTime ?? null,
      d.closeTime ?? null,
      environment,
      ...(hasType ? [d.businessType ?? "restaurant"] : []),
      ...(business ? [business.created.merchantId, business.created.outletId] : []),
    ],
  };
  if (business) await executeBatch([
    ...business.statements,
    ...(await hasColumn("merchants", "merchant_code") ? [{
      sql: "UPDATE merchants SET merchant_code=? WHERE id=? AND (merchant_code IS NULL OR merchant_code='')",
      args: [merchantCodeFor(business.created.merchantId), business.created.merchantId],
    }] : []),
    restaurantInsert,
  ]);
  else await db.execute(restaurantInsert);

  const res = business
    ? await db.execute({
        sql: `SELECT restaurant.*, outlet.code AS outlet_code, merchant.merchant_code
              FROM restaurants restaurant
              LEFT JOIN merchant_outlets outlet ON outlet.id=restaurant.outlet_id
              LEFT JOIN merchants merchant ON merchant.id=restaurant.merchant_id
              WHERE restaurant.id=?`,
        args: [id],
      })
    : await db.execute({ sql: "SELECT * FROM restaurants WHERE id = ?", args: [id] });
  return c.json({ restaurant: res.rows[0] }, 201);
});

/** The signed-in account's own restaurant, if they have one — 404 rather
 * than an empty object, so the restaurant app can tell "no restaurant yet"
 * apart from "restaurant with no fields set". */
restaurantRoutes.get("/restaurants/me", requireAuth, requireRole("customer"), async (c) => {
  const user = c.get("user");
  const owned = (await ownedRestaurantRows(user.sub)).rows[0];
  if (!owned) return c.json({ error: "not_found" }, 404);
  const linked = await hasTable("merchants") && await hasTable("merchant_outlets")
    && await hasColumn("restaurants", "outlet_id") && await hasColumn("merchants", "merchant_code");
  const res = await db.execute({
    sql: linked
      ? `SELECT restaurant.*, outlet.code AS outlet_code, merchant.merchant_code
         FROM restaurants restaurant
         LEFT JOIN merchant_outlets outlet ON outlet.id=restaurant.outlet_id
         LEFT JOIN merchants merchant ON merchant.id=restaurant.merchant_id
         WHERE restaurant.owner_id=? AND restaurant.id=?`
      : "SELECT * FROM restaurants WHERE owner_id = ? AND id = ?",
    args: [user.sub, String(owned.id)],
  });
  const restaurant = res.rows[0] as Row | undefined;
  if (!restaurant) return c.json({ error: "not_found" }, 404);
  return c.json({ restaurant: await reconcileFoodHours(restaurant) });
});

const updateSchema = patchSchema(profileSchema).extend({
  themeScene: z.string().refine(isColourScene).optional(),
  themeMode: z.enum(["auto","light","dark"]).optional(),
  isOpen: z.boolean().optional(),
});

/** Everything except `status` (admin-only, see below) — a restaurant
 * manages its own profile and open/closed state freely. */
restaurantRoutes.patch("/restaurants/me", requireAuth, requireRole("customer"), async (c) => {
  const user = c.get("user");
  const parsed = updateSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;

  const existing = await ownedRestaurantRows(user.sub);
  if (existing.rows.length === 0) return c.json({ error: "not_found" }, 404);

  const currentRow = existing.rows[0] as Row;
  const fields: Record<string, unknown> = {};
  if(d.themeScene!==undefined||d.themeMode!==undefined){
    if(!await hasColumn("restaurants","theme_scene")||!await hasColumn("restaurants","theme_mode"))return c.json({error:"food_style_unavailable",message:"Food business themes are being enabled. Please try again shortly."},503);
    if(d.themeScene!==undefined)fields.theme_scene=d.themeScene;
    if(d.themeMode!==undefined)fields.theme_mode=d.themeMode;
  }
  const hasPrivacyCols = await hasColumn("restaurants", "premise_privacy");
  const hasReviewCol = await hasColumn("restaurants", "review_required_reason");
  let materialChangeReason: string | null = null;
  if (d.businessType !== undefined) {
    if (await hasColumn("restaurants", "business_type")) {
      fields.business_type = d.businessType;
      if (currentRow.status === "active" && currentRow.business_type && currentRow.business_type !== d.businessType) {
        materialChangeReason = `Category changed from ${currentRow.business_type} to ${d.businessType}`;
      }
    }
    else if (d.businessType !== "restaurant") return c.json({error:"food_categories_unavailable", message:"Food categories are being enabled. Please try again shortly."}, 503);
  }
  if (d.name != null) fields.name = d.name;
  if (d.description != null) fields.description = d.description;
  if (d.cuisine != null) fields.cuisine = d.cuisine;
  if (d.phone != null) fields.phone = d.phone;
  if (d.address != null) {
    fields.address = d.address;
    if (currentRow.status === "active" && currentRow.address && currentRow.address !== d.address) {
      materialChangeReason = materialChangeReason ? `${materialChangeReason}; address changed` : "Pickup address changed";
    }
  }
  if (d.lat != null) fields.lat = d.lat;
  if (d.lng != null) fields.lng = d.lng;
  if (hasPrivacyCols && d.premisePrivacy !== undefined) fields.premise_privacy = d.premisePrivacy;
  if (hasPrivacyCols && d.coarseArea !== undefined) fields.coarse_area = d.coarseArea;
  if (d.isOpen != null) {
    fields.is_open = d.isOpen ? 1 : 0;
    if (await hasColumn("restaurants", "manual_availability_at")) fields.manual_availability_at = new Date().toISOString();
  }
  if (d.openTime !== undefined) fields.open_time = d.openTime;
  if (d.closeTime !== undefined) fields.close_time = d.closeTime;
  if (materialChangeReason) {
    fields.status = "pending_approval";
    if (hasReviewCol) fields.review_required_reason = materialChangeReason;
  }

  const keys = Object.keys(fields);
  if (keys.length > 0) {
    const setClause = keys.map((k) => `${k} = ?`).join(", ");
    const statements = [
      {
        sql: `UPDATE restaurants SET ${setClause}${keys.every(key=>key.startsWith("theme_"))?"":", updated_at = datetime('now')"} WHERE owner_id = ? AND id = ?`,
        args: [...keys.map((k) => fields[k]), user.sub, String(currentRow.id)] as never,
      },
    ];
    if (currentRow.outlet_id && (d.name != null || d.phone != null || d.address != null || d.lat != null || d.lng != null)) {
      statements.push({
        sql: `UPDATE merchant_outlets
              SET name = COALESCE(?, name), phone = COALESCE(?, phone), address = COALESCE(?, address),
                  lat = COALESCE(?, lat), lng = COALESCE(?, lng), updated_at = datetime('now')
              WHERE id = ?`,
        args: [d.name ?? null, d.phone ?? null, d.address ?? null, d.lat ?? null, d.lng ?? null, String(currentRow.outlet_id)] as never,
      });
    }
    if (statements.length > 1) await executeBatch(statements);
    else await db.execute(statements[0]);
  }

  const res = await ownedRestaurantRows(user.sub);
  return c.json({ restaurant: res.rows[0] });
});

// ---------------------------------------------------------------------------
// Admin directory — approve/suspend, same shape as rider verification.
// ---------------------------------------------------------------------------

restaurantRoutes.get("/admin/restaurants", requireAuth, requireRole("admin"), requirePermission("restaurants.view"), async (c) => {
  const status = c.req.query("status")?.trim();
  const requested = c.req.query("environment");
  const viewing = requested === "live" || requested === "sandbox" ? requested : await getPlatformEnvironment();
  const conditions: string[] = ["r.environment = ?", demoPeopleFilter(viewing, "r.id")];
  const args: string[] = [viewing];
  if (status) {
    conditions.push("r.status = ?");
    args.push(status);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const res = await db.execute({
    sql: `SELECT r.*, u.name as owner_name, u.phone as owner_phone, u.email as owner_email
          FROM restaurants r JOIN users u ON u.id = r.owner_id
          ${where}
          ORDER BY r.created_at DESC`,
    args,
  });
  return c.json({ restaurants: res.rows });
});

const statusSchema = z.object({ status: z.enum(["pending_approval", "active", "suspended"]) });

restaurantRoutes.post(
  "/admin/restaurants/:id/status",
  requireAuth,
  requireRole("admin"),
  requirePermission("restaurants.manage"),
  async (c) => {
    const id = c.req.param("id") as string;
    const admin = c.get("user");
    const parsed = statusSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

    const environment = await getPlatformEnvironment();
    const before = await db.execute({ sql: "SELECT * FROM restaurants WHERE id = ? AND environment = ?", args: [id, environment] });
    const restaurant = before.rows[0] as Row | undefined;
    if (!restaurant) return c.json({ error: "not_found" }, 404);

    await db.execute({
      sql: "UPDATE restaurants SET status = ?, updated_at = datetime('now') WHERE id = ? AND environment = ?",
      args: [parsed.data.status, id, environment],
    });

    await logActivity({
      actor: { sub: admin.sub, name: admin.name, adminRole: isAdminRole(admin.adminRole) ? admin.adminRole : null },
      action: "restaurant.status",
      entityType: "restaurant",
      entityId: id,
      summary: `${restaurant.name} — status changed from ${restaurant.status} to ${parsed.data.status}`,
      before: { status: restaurant.status },
      after: { status: parsed.data.status },
      ip: clientIp(c),
    });

    const updated = await db.execute({ sql: "SELECT * FROM restaurants WHERE id = ?", args: [id] });
    return c.json({ restaurant: updated.rows[0] });
  },
);

const safetyIncidentSchema = z.object({
  severity: z.enum(["low", "medium", "high", "critical"]),
  reason: z.string().trim().min(5).max(1000),
  stopSale: z.boolean().default(true),
});

restaurantRoutes.post(
  "/admin/restaurants/:id/safety-incident",
  requireAuth,
  requireRole("admin"),
  requirePermission("restaurants.manage"),
  async (c) => {
    if (!(await hasTable("food_safety_incidents"))) {
      return c.json({ error: "safety_incidents_unavailable" }, 503);
    }
    const id = c.req.param("id") as string;
    const admin = c.get("user");
    const parsed = safetyIncidentSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const environment = await getPlatformEnvironment();
    const before = await db.execute({ sql: "SELECT * FROM restaurants WHERE id = ? AND environment = ?", args: [id, environment] });
    const restaurant = before.rows[0] as Row | undefined;
    if (!restaurant) return c.json({ error: "not_found" }, 404);

    const incidentId = newId("fsi");
    const statements = [
      {
        sql: `INSERT INTO food_safety_incidents (id, restaurant_id, environment, severity, reason, stop_sale, reported_by)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [incidentId, id, environment, parsed.data.severity, parsed.data.reason, parsed.data.stopSale ? 1 : 0, admin.sub],
      },
      ...(parsed.data.stopSale
        ? [{
            sql: "UPDATE restaurants SET status = 'suspended', is_open = 0, updated_at = datetime('now') WHERE id = ? AND environment = ?",
            args: [id, environment],
          }]
        : []),
    ];
    if (statements.length > 1) await executeBatch(statements);
    else await db.execute(statements[0]);
    await logActivity({
      actor: { sub: admin.sub, name: admin.name, adminRole: isAdminRole(admin.adminRole) ? admin.adminRole : null },
      action: "restaurant.safety_incident",
      entityType: "restaurant",
      entityId: id,
      summary: `${restaurant.name} — food safety incident (${parsed.data.severity})${parsed.data.stopSale ? " with immediate stop-sale" : ""}`,
      before: { status: restaurant.status, is_open: restaurant.is_open },
      after: { incidentId, severity: parsed.data.severity, stopSale: parsed.data.stopSale },
      ip: clientIp(c),
    });
    return c.json({ incidentId, stopSaleApplied: parsed.data.stopSale }, 201);
  },
);
