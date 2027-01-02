import {
  WHOLESALE_UNITS,
  evaluateSettlementVariance,
  evaluateWholesaleMoq,
  isWholesaleUnitId,
} from "@peebee/shared";
import { Hono } from "hono";
import { z } from "zod";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { ledgerBalance, postLedgerTransaction } from "../ledger/service.js";
import { getRelaySettings } from "../relay/settings.js";
import { createLotDraft, dispatchHarvestRescueAlerts, refundExpiredPool, serializePoolRow } from "./phase2.js";
import { createWholesaleRelayLegs, listBusCorridors, quoteBusCorridor, settleWholesaleRelayLeg } from "./phase3.js";
import {
  generateHandoverPin,
  getEffectiveProductRule,
  listCategoryRules,
  quoteWholesaleOrder,
  redactBuyerAddress,
  serializeLotRow,
} from "./service.js";
import { getWholesaleSettings, setWholesaleSettings } from "./settings.js";

type Row = Record<string, unknown>;

export const wholesaleRoutes = new Hono();

const settingsPatchSchema = z.object({
  enabled: z.boolean().optional(),
  featuredOnBuy: z.boolean().optional(),
  buyNavPriority: z.number().int().min(1).max(99).optional(),
  acceptableVariancePct: z.number().min(0).max(25).optional(),
  relayDwellHours: z.number().min(0).max(48).optional(),
  certRenewalAlertDays: z.number().int().min(1).max(365).optional(),
  defaultCommissionPct: z.number().min(0).max(30).optional(),
  rescuePushEnabled: z.boolean().optional(),
  rescuePushRadiusKm: z.number().int().min(1).max(100).optional(),
  poolingEnabled: z.boolean().optional(),
  poolWindowHours: z.number().int().min(1).max(168).optional(),
  ussdVoicePostingEnabled: z.boolean().optional(),
  intercityBusRelayEnabled: z.boolean().optional(),
  relayPerLegSettlementEnabled: z.boolean().optional(),
  busDefaultDwellHours: z.number().min(0).max(48).optional(),
});

async function serializationOpts() {
  const [ws, relay] = await Promise.all([getWholesaleSettings(), getRelaySettings()]);
  return {
    relayEnabled: relay.enabled,
    busRelayEnabled: ws.intercityBusRelayEnabled,
    matatuSpeedKmh: relay.matatuSpeedKmh,
    relayDwellHours: ws.relayDwellHours,
    busDwellHours: ws.busDefaultDwellHours,
  };
}

// ---------------------------------------------------------------------------
// Public / Buyer Discovery & Quoting (Phase 1)
// ---------------------------------------------------------------------------

wholesaleRoutes.get("/wholesale/meta", async (c) => {
  const [settings, categories] = await Promise.all([getWholesaleSettings(), listCategoryRules()]);
  return c.json({ settings, units: WHOLESALE_UNITS, categories });
});

wholesaleRoutes.get("/wholesale/lots", async (c) => {
  const settings = await getWholesaleSettings();
  if (!settings.enabled) return c.json({ enabled: false, lots: [] });
  if (!(await hasTable("wholesale_lots"))) return c.json({ enabled: true, lots: [], migrationPending: true });

  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const category = (c.req.query("category") ?? "").trim();
  const district = (c.req.query("district") ?? "").trim();
  const staplesOnly = c.req.query("staples") === "1";
  const rescueOnly = c.req.query("rescue") === "1";
  const poolOnly = c.req.query("pool") === "1";

  const conditions: string[] = ["l.active = 1"];
  const args: (string | number)[] = [];
  if (category) {
    conditions.push("l.category = ?");
    args.push(category);
  }
  if (district) {
    conditions.push("LOWER(l.district) = LOWER(?)");
    args.push(district);
  }
  if (staplesOnly) conditions.push("l.is_kitchen_staple = 1");
  if (rescueOnly) conditions.push("l.freshness_tier IN ('harvest_rescue', 'clearance')");
  if (poolOnly) conditions.push("l.pool_eligible = 1");
  if (q) {
    conditions.push("(LOWER(l.title) LIKE ? OR LOWER(COALESCE(l.description, '')) LIKE ? OR LOWER(l.district) LIKE ?)");
    const like = `%${q}%`;
    args.push(like, like, like);
  }

  const hasSuppliers = await hasTable("wholesale_suppliers");
  const sql = hasSuppliers
    ? `SELECT l.*, s.business_name AS supplier_name, s.supplier_type, s.quality_verified
       FROM wholesale_lots l
       LEFT JOIN wholesale_suppliers s ON s.id = l.supplier_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY l.updated_at DESC
       LIMIT 100`
    : `SELECT l.* FROM wholesale_lots l WHERE ${conditions.join(" AND ")} ORDER BY l.updated_at DESC LIMIT 100`;

  const res = await db.execute({ sql, args });
  const opts = await serializationOpts();
  const lots = (res.rows as Row[]).map((r) => serializeLotRow(r, opts));
  return c.json({ enabled: true, lots });
});

wholesaleRoutes.get("/wholesale/lots/:id", async (c) => {
  const id = c.req.param("id") as string;
  if (!(await hasTable("wholesale_lots"))) return c.json({ error: "Wholesale not migrated" }, 503);
  const res = await db.execute({
    sql: `SELECT l.*, s.business_name AS supplier_name, s.supplier_type, s.quality_verified
          FROM wholesale_lots l
          LEFT JOIN wholesale_suppliers s ON s.id = l.supplier_id
          WHERE l.id = ? AND l.active = 1 LIMIT 1`,
    args: [id],
  });
  const row = res.rows[0] as Row | undefined;
  if (!row) return c.json({ error: "Lot not found" }, 404);
  const opts = await serializationOpts();
  return c.json({ lot: serializeLotRow(row, opts) });
});

wholesaleRoutes.post("/wholesale/quote", async (c) => {
  const parsed = z.object({
    lotId: z.string().min(1),
    qty: z.number().int().min(1),
    distanceKm: z.number().min(0).max(1500).default(10),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid quote request" }, 400);
  if (!(await hasTable("wholesale_lots"))) return c.json({ error: "Wholesale not migrated" }, 503);

  const res = await db.execute({
    sql: "SELECT * FROM wholesale_lots WHERE id = ? AND active = 1 LIMIT 1",
    args: [parsed.data.lotId],
  });
  const row = res.rows[0] as Row | undefined;
  if (!row) return c.json({ error: "Lot not found" }, 404);
  const lot = serializeLotRow(row, await serializationOpts());
  const rule = await getEffectiveProductRule(lot.id, lot.category);
  const moq = evaluateWholesaleMoq({
    qty: parsed.data.qty,
    unitPriceUgx: lot.effectiveUnitPriceUgx,
    moqQty: Math.max(lot.moqQty, rule.minOrderQty),
    minOrderValueUgx: rule.minOrderValueUgx,
    availableQty: lot.availableQty,
  });
  const quote = await quoteWholesaleOrder({ lot, qty: parsed.data.qty, distanceKm: parsed.data.distanceKm });
  return c.json({ moq, quote });
});

// ---------------------------------------------------------------------------
// Supplier Onboarding, Lots & Certs (Phase 1)
// ---------------------------------------------------------------------------

wholesaleRoutes.post("/wholesale/suppliers/apply", requireAuth, async (c) => {
  const user = c.get("user");
  const parsed = z.object({
    businessName: z.string().min(2).max(120),
    supplierType: z.enum(["farm", "aggregator", "distributor", "wholesaler", "processor"]),
    district: z.string().min(2).max(80),
    area: z.string().max(120).optional(),
    phone: z.string().max(32).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid supplier application" }, 400);
  if (!(await hasTable("wholesale_suppliers"))) return c.json({ error: "Wholesale not migrated" }, 503);

  const existing = await db.execute({
    sql: "SELECT * FROM wholesale_suppliers WHERE user_id = ? LIMIT 1",
    args: [user.sub],
  });
  if (existing.rows[0]) {
    return c.json({ supplier: existing.rows[0], alreadyApplied: true });
  }
  const id = newId("wsup");
  await db.execute({
    sql: `INSERT INTO wholesale_suppliers (id, user_id, business_name, supplier_type, district, area, phone, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
    args: [id, user.sub, parsed.data.businessName, parsed.data.supplierType, parsed.data.district, parsed.data.area ?? null, parsed.data.phone ?? null],
  });
  return c.json({ id, status: "pending" }, 201);
});

wholesaleRoutes.get("/wholesale/supplier/me", requireAuth, async (c) => {
  const user = c.get("user");
  if (!(await hasTable("wholesale_suppliers"))) return c.json({ supplier: null, lots: [], certs: [] });
  const supRes = await db.execute({ sql: "SELECT * FROM wholesale_suppliers WHERE user_id = ? LIMIT 1", args: [user.sub] });
  const supplier = supRes.rows[0] as Row | undefined;
  if (!supplier) return c.json({ supplier: null, lots: [], certs: [] });

  const opts = await serializationOpts();
  const [lotsRows, certsRows] = await Promise.all([
    (await hasTable("wholesale_lots"))
      ? db.execute({ sql: "SELECT * FROM wholesale_lots WHERE supplier_id = ? ORDER BY updated_at DESC", args: [String(supplier.id)] }).then((r) => r.rows as Row[])
      : Promise.resolve([] as Row[]),
    (await hasTable("wholesale_cert_approvals"))
      ? db.execute({ sql: "SELECT * FROM wholesale_cert_approvals WHERE supplier_id = ? ORDER BY created_at DESC", args: [String(supplier.id)] }).then((r) => r.rows as Row[])
      : Promise.resolve([] as Row[]),
  ]);
  return c.json({
    supplier,
    lots: lotsRows.map((r) => serializeLotRow(r, opts)),
    certs: certsRows,
  });
});

wholesaleRoutes.post("/wholesale/lots", requireAuth, async (c) => {
  const user = c.get("user");
  const parsed = z.object({
    title: z.string().min(2).max(160),
    category: z.string().min(2).max(60),
    description: z.string().max(1000).optional(),
    unit: z.string().refine(isWholesaleUnitId, "Invalid wholesale unit"),
    basePriceUgx: z.number().int().min(100),
    moqQty: z.number().int().min(1).default(1),
    availableQty: z.number().int().min(1),
    tierBreaks: z.array(z.object({ minQty: z.number().int().min(1), unitPriceUgx: z.number().int().min(100) })).optional(),
    district: z.string().min(2).max(80),
    originArea: z.string().max(120).optional(),
    perishability: z.enum(["ambient", "semi_perishable", "perishable", "highly_perishable"]).default("semi_perishable"),
    freshnessTier: z.enum(["standard", "fresh_today", "harvest_rescue", "clearance"]).default("standard"),
    rescueDiscountPct: z.number().int().min(0).max(70).default(0),
    shelfLifeHours: z.number().int().min(6).max(8760).default(72),
    poolEligible: z.boolean().default(false),
    isKitchenStaple: z.boolean().default(false),
    photoUrl: z.string().max(500).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid lot payload", issues: parsed.error.issues }, 400);
  if (!(await hasTable("wholesale_suppliers")) || !(await hasTable("wholesale_lots"))) {
    return c.json({ error: "Wholesale not migrated" }, 503);
  }
  const supRes = await db.execute({ sql: "SELECT id, status FROM wholesale_suppliers WHERE user_id = ? LIMIT 1", args: [user.sub] });
  const sup = supRes.rows[0] as Row | undefined;
  if (!sup) return c.json({ error: "Register as a wholesale supplier first" }, 403);
  if (String(sup.status) !== "approved") {
    return c.json({ error: "Your wholesale supplier account must be approved before posting lots." }, 403);
  }

  const id = newId("wlot");
  const d = parsed.data;
  await db.execute({
    sql: `INSERT INTO wholesale_lots
          (id, supplier_id, title, category, description, unit, base_price_ugx, moq_qty, available_qty,
           tier_breaks_json, district, origin_area, perishability, freshness_tier, rescue_discount_pct,
           shelf_life_hours, pool_eligible, is_kitchen_staple, photo_url, active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    args: [
      id,
      String(sup.id),
      d.title,
      d.category,
      d.description ?? null,
      d.unit,
      d.basePriceUgx,
      d.moqQty,
      d.availableQty,
      JSON.stringify(d.tierBreaks ?? []),
      d.district,
      d.originArea ?? null,
      d.perishability,
      d.freshnessTier,
      d.rescueDiscountPct,
      d.shelfLifeHours,
      d.poolEligible ? 1 : 0,
      d.isKitchenStaple ? 1 : 0,
      d.photoUrl ?? null,
    ],
  });

  if (d.freshnessTier === "harvest_rescue" || d.freshnessTier === "clearance") {
    await dispatchHarvestRescueAlerts(id).catch(() => undefined);
  }
  return c.json({ id }, 201);
});

wholesaleRoutes.patch("/wholesale/lots/:id", requireAuth, async (c) => {
  const user = c.get("user");
  const lotId = c.req.param("id") as string;
  const parsed = z.object({
    title: z.string().min(2).max(160).optional(),
    basePriceUgx: z.number().int().min(100).optional(),
    availableQty: z.number().int().min(0).optional(),
    freshnessTier: z.enum(["standard", "fresh_today", "harvest_rescue", "clearance"]).optional(),
    rescueDiscountPct: z.number().int().min(0).max(70).optional(),
    poolEligible: z.boolean().optional(),
    active: z.boolean().optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid lot update" }, 400);
  if (!(await hasTable("wholesale_lots")) || !(await hasTable("wholesale_suppliers"))) {
    return c.json({ error: "Wholesale not migrated" }, 503);
  }
  const ownerRes = await db.execute({
    sql: `SELECT l.id, s.user_id AS supplier_user_id
          FROM wholesale_lots l
          LEFT JOIN wholesale_suppliers s ON s.id = l.supplier_id
          WHERE l.id = ? LIMIT 1`,
    args: [lotId],
  });
  const owner = ownerRes.rows[0] as Row | undefined;
  if (!owner) return c.json({ error: "Lot not found" }, 404);
  if (String(owner.supplier_user_id ?? "") !== user.sub && user.role !== "admin") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const updates: string[] = ["updated_at = datetime('now')"];
  const args: (string | number)[] = [];
  const d = parsed.data;
  if (d.title != null) { updates.push("title = ?"); args.push(d.title); }
  if (d.basePriceUgx != null) { updates.push("base_price_ugx = ?"); args.push(d.basePriceUgx); }
  if (d.availableQty != null) { updates.push("available_qty = ?"); args.push(d.availableQty); }
  if (d.freshnessTier != null) { updates.push("freshness_tier = ?"); args.push(d.freshnessTier); }
  if (d.rescueDiscountPct != null) { updates.push("rescue_discount_pct = ?"); args.push(d.rescueDiscountPct); }
  if (d.poolEligible != null) { updates.push("pool_eligible = ?"); args.push(d.poolEligible ? 1 : 0); }
  if (d.active != null) { updates.push("active = ?"); args.push(d.active ? 1 : 0); }
  args.push(lotId);
  await db.execute({ sql: `UPDATE wholesale_lots SET ${updates.join(", ")} WHERE id = ?`, args });
  return c.json({ ok: true });
});

wholesaleRoutes.post("/wholesale/certs", requireAuth, async (c) => {
  const user = c.get("user");
  const parsed = z.object({
    certType: z.string().min(2).max(80),
    certNumber: z.string().max(80).optional(),
    documentKey: z.string().max(300).optional(),
    expiresAt: z.string().max(40).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid certification submission" }, 400);
  if (!(await hasTable("wholesale_suppliers")) || !(await hasTable("wholesale_cert_approvals"))) {
    return c.json({ error: "Wholesale not migrated" }, 503);
  }
  const supRes = await db.execute({ sql: "SELECT id FROM wholesale_suppliers WHERE user_id = ? LIMIT 1", args: [user.sub] });
  const sup = supRes.rows[0] as Row | undefined;
  if (!sup) return c.json({ error: "Supplier profile required" }, 403);

  const id = newId("wcert");
  await db.execute({
    sql: `INSERT INTO wholesale_cert_approvals (id, supplier_id, cert_type, cert_number, document_key, expires_at, status)
          VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
    args: [id, String(sup.id), parsed.data.certType, parsed.data.certNumber ?? null, parsed.data.documentKey ?? null, parsed.data.expiresAt ?? null],
  });
  return c.json({ id, status: "pending" }, 201);
});

// ---------------------------------------------------------------------------
// Orders & Escrow Settlement (Phase 1)
// ---------------------------------------------------------------------------

wholesaleRoutes.get("/wholesale/orders", requireAuth, async (c) => {
  const user = c.get("user");
  if (!(await hasTable("wholesale_orders"))) return c.json({ orders: [] });
  const role = c.req.query("role") === "supplier" ? "supplier" : "buyer";

  if (role === "supplier") {
    const supRes = (await hasTable("wholesale_suppliers"))
      ? await db.execute({ sql: "SELECT id FROM wholesale_suppliers WHERE user_id = ? LIMIT 1", args: [user.sub] })
      : { rows: [] };
    const sup = supRes.rows[0] as Row | undefined;
    if (!sup) return c.json({ orders: [] });
    const res = await db.execute({
      sql: "SELECT * FROM wholesale_orders WHERE supplier_id = ? ORDER BY created_at DESC LIMIT 100",
      args: [String(sup.id)],
    });
    const orders = (res.rows as Row[]).map((r) => ({
      ...r,
      handover_pin: undefined, // Never leak buyer handover PIN to supplier before handoff
      ...redactBuyerAddress(r, true),
    }));
    return c.json({ orders });
  }

  const res = await db.execute({
    sql: "SELECT * FROM wholesale_orders WHERE buyer_user_id = ? ORDER BY created_at DESC LIMIT 100",
    args: [user.sub],
  });
  return c.json({ orders: res.rows });
});

wholesaleRoutes.post("/wholesale/orders", requireAuth, async (c) => {
  const user = c.get("user");
  const parsed = z.object({
    lotId: z.string().min(1),
    qty: z.number().int().min(1),
    distanceKm: z.number().min(0).max(1500).default(10),
    deliveryMode: z.enum(["direct_vehicle", "matatu_relay", "bus_relay", "pickup_only"]).optional(),
    corridorId: z.string().optional(),
    buyerAddressType: z.enum(["commercial", "private_home"]).default("commercial"),
    buyerArea: z.string().max(120).optional(),
    buyerLat: z.number().optional(),
    buyerLng: z.number().optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid order request" }, 400);
  if (!(await hasTable("wholesale_lots")) || !(await hasTable("wholesale_orders"))) {
    return c.json({ error: "Wholesale not migrated" }, 503);
  }

  const res = await db.execute({
    sql: `SELECT l.*, s.user_id AS supplier_user_id
          FROM wholesale_lots l
          LEFT JOIN wholesale_suppliers s ON s.id = l.supplier_id
          WHERE l.id = ? AND l.active = 1 LIMIT 1`,
    args: [parsed.data.lotId],
  });
  const row = res.rows[0] as Row | undefined;
  if (!row) return c.json({ error: "Lot not found" }, 404);
  if (row.supplier_user_id && String(row.supplier_user_id) === user.sub) {
    return c.json({ error: "Suppliers cannot buy their own lot" }, 400);
  }

  const lot = serializeLotRow(row, await serializationOpts());
  const rule = await getEffectiveProductRule(lot.id, lot.category);
  const moq = evaluateWholesaleMoq({
    qty: parsed.data.qty,
    unitPriceUgx: lot.effectiveUnitPriceUgx,
    moqQty: Math.max(lot.moqQty, rule.minOrderQty),
    minOrderValueUgx: rule.minOrderValueUgx,
    availableQty: lot.availableQty,
  });
  if (!moq.ok) return c.json({ error: moq.reason ?? "MOQ not met", moq }, 400);

  const quote = await quoteWholesaleOrder({ lot, qty: parsed.data.qty, distanceKm: parsed.data.distanceKm });
  const chosenMode = parsed.data.deliveryMode ?? quote.delivery.recommendedMode;
  if (!quote.delivery.eligibleModes.includes(chosenMode)) {
    return c.json({
      error: quote.delivery.relayBlockedReason ?? `Delivery mode "${chosenMode}" is not eligible for this order.`,
      eligibleModes: quote.delivery.eligibleModes,
    }, 400);
  }
  if (chosenMode === "bus_relay") {
    if (!parsed.data.corridorId) {
      return c.json({ error: "A regional bus corridorId is required for bus_relay orders." }, 400);
    }
    const corridorQuote = await quoteBusCorridor({
      corridorId: parsed.data.corridorId,
      weightKg: quote.delivery.totalWeightKg,
      shelfLifeHours: rule.shelfLifeHours,
    });
    if (!corridorQuote) return c.json({ error: "Bus corridor not found." }, 404);
    if (!corridorQuote.check.feasible) {
      return c.json({ error: corridorQuote.check.blockedReason ?? "Bus corridor not feasible for this lot." }, 400);
    }
  }
  const orderId = newId("word");
  const pin = generateHandoverPin();

  await db.execute({
    sql: `INSERT INTO wholesale_orders
          (id, lot_id, supplier_id, buyer_user_id, qty, unit, unit_price_ugx, subtotal_ugx, delivery_fee_ugx,
           commission_ugx, total_ugx, delivery_mode, corridor_id, buyer_address_type, buyer_area, buyer_lat,
           buyer_lng, distance_km, handover_pin, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'quoted')`,
    args: [
      orderId,
      lot.id,
      lot.supplierId,
      user.sub,
      parsed.data.qty,
      lot.unit,
      quote.unitPriceUgx,
      quote.subtotalUgx,
      quote.deliveryFeeUgx,
      quote.commissionUgx,
      quote.totalUgx,
      chosenMode,
      parsed.data.corridorId ?? null,
      parsed.data.buyerAddressType,
      parsed.data.buyerArea ?? null,
      parsed.data.buyerLat ?? null,
      parsed.data.buyerLng ?? null,
      parsed.data.distanceKm,
      pin,
    ],
  });

  let relayLegs: unknown[] = [];
  if (chosenMode === "bus_relay" || chosenMode === "matatu_relay") {
    relayLegs = await createWholesaleRelayLegs(orderId, quote.deliveryFeeUgx);
  }

  return c.json({ id: orderId, handoverPin: pin, quote, relayLegs }, 201);
});

wholesaleRoutes.post("/wholesale/orders/:id/fund", requireAuth, async (c) => {
  const user = c.get("user");
  const orderId = c.req.param("id") as string;
  if (!(await hasTable("wholesale_orders"))) return c.json({ error: "Wholesale not migrated" }, 503);

  const res = await db.execute({ sql: "SELECT * FROM wholesale_orders WHERE id = ? LIMIT 1", args: [orderId] });
  const order = res.rows[0] as Row | undefined;
  if (!order) return c.json({ error: "Order not found" }, 404);
  if (String(order.buyer_user_id) !== user.sub) return c.json({ error: "Forbidden" }, 403);
  if (String(order.status) !== "quoted") return c.json({ error: "Order already funded or closed" }, 400);

  const totalUgx = Math.round(Number(order.total_ugx ?? 0));
  const environment = await getPlatformEnvironment();
  const balance = await ledgerBalance({ ownerType: "customer", ownerId: user.sub, purpose: "wallet", environment });
  if (balance < totalUgx) {
    return c.json({ error: "Insufficient wallet balance to fund wholesale escrow.", balanceUgx: balance, requiredUgx: totalUgx }, 402);
  }
  const orderQty = Math.max(1, Math.floor(Number(order.qty ?? 1)));
  if (await hasTable("wholesale_lots")) {
    const reserve = await db.execute({
      sql: "UPDATE wholesale_lots SET available_qty = available_qty - ?, updated_at = datetime('now') WHERE id = ? AND active = 1 AND available_qty >= ?",
      args: [orderQty, String(order.lot_id), orderQty],
    });
    if ((reserve.rowsAffected ?? 0) === 0) {
      return c.json({ error: "Insufficient stock left in this wholesale lot." }, 409);
    }
  }
  const idempotencyKey = `wholesale-escrow-fund:${orderId}`;
  const tx = await postLedgerTransaction({
    kind: "wholesale_escrow_fund",
    idempotencyKey,
    environment,
    referenceType: "wholesale_order",
    referenceId: orderId,
    description: `Wholesale escrow hold for order ${orderId}`,
    actorId: user.sub,
    postings: [
      { ownerType: "customer", ownerId: user.sub, purpose: "wallet", environment, amount: -totalUgx },
      { ownerType: "platform", ownerId: "peebee", purpose: "wholesale_escrow", environment, amount: totalUgx },
    ],
    additionalStatements: [
      {
        sql: "UPDATE wholesale_orders SET status = 'escrow_funded', escrow_ledger_tx_id = ?, updated_at = datetime('now') WHERE id = ?",
        args: [idempotencyKey, orderId],
      },
    ],
  });
  return c.json({ status: "escrow_funded", ledgerTxId: tx.id });
});

wholesaleRoutes.post("/wholesale/orders/:id/settle", requireAuth, async (c) => {
  const user = c.get("user");
  const orderId = c.req.param("id") as string;
  const parsed = z.object({
    handoverPin: z.string().length(4),
    receivedQty: z.number().min(0),
    pickupPhotoKey: z.string().max(300).optional(),
    stationPhotoKey: z.string().max(300).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid settlement payload" }, 400);
  if (!(await hasTable("wholesale_orders"))) return c.json({ error: "Wholesale not migrated" }, 503);

  const res = await db.execute({
    sql: `SELECT o.*, s.user_id AS supplier_user_id
          FROM wholesale_orders o
          LEFT JOIN wholesale_suppliers s ON s.id = o.supplier_id
          WHERE o.id = ? LIMIT 1`,
    args: [orderId],
  });
  const order = res.rows[0] as Row | undefined;
  if (!order) return c.json({ error: "Order not found" }, 404);
  const buyerUserId = String(order.buyer_user_id ?? "");
  const supplierUserId = String(order.supplier_user_id ?? "");
  if (user.sub !== buyerUserId && user.sub !== supplierUserId && user.role !== "admin") {
    return c.json({ error: "Forbidden" }, 403);
  }
  if (String(order.status) === "settled") return c.json({ error: "Order already settled" }, 400);
  if (String(order.status) === "quoted") return c.json({ error: "Order escrow not funded yet" }, 400);
  if (order.handover_pin_locked_at) {
    return c.json({ error: "Handover PIN locked after too many invalid attempts. Contact support." }, 423);
  }
  if (String(order.handover_pin) !== parsed.data.handoverPin) {
    const nextAttempts = Number(order.handover_pin_attempts ?? 0) + 1;
    await db.execute({
      sql: `UPDATE wholesale_orders
            SET handover_pin_attempts = ?, handover_pin_locked_at = CASE WHEN ? >= 5 THEN datetime('now') ELSE handover_pin_locked_at END, updated_at = datetime('now')
            WHERE id = ?`,
      args: [nextAttempts, nextAttempts, orderId],
    });
    return c.json({ error: nextAttempts >= 5 ? "Handover PIN locked after 5 invalid attempts." : "Invalid handover PIN" }, 400);
  }

  const ws = await getWholesaleSettings();
  const subtotalUgx = Math.round(Number(order.subtotal_ugx ?? 0));
  const variance = evaluateSettlementVariance({
    orderedQty: Number(order.qty ?? 0),
    receivedQty: parsed.data.receivedQty,
    unitPriceUgx: Number(order.unit_price_ugx ?? 0),
    acceptableVariancePct: ws.acceptableVariancePct,
  });

  if (variance.requiresReview) {
    await db.execute({
      sql: `UPDATE wholesale_orders
            SET status = 'disputed', received_qty = ?, variance_pct = ?, pickup_photo_key = COALESCE(?, pickup_photo_key),
                station_photo_key = COALESCE(?, station_photo_key), updated_at = datetime('now')
            WHERE id = ?`,
      args: [parsed.data.receivedQty, variance.variancePct, parsed.data.pickupPhotoKey ?? null, parsed.data.stationPhotoKey ?? null, orderId],
    });
    return c.json({ status: "disputed", variance, message: "Weight variance exceeds tolerance; flagged for review." }, 409);
  }

  const environment = await getPlatformEnvironment();
  // Never pay out more than the escrowed goods subtotal; refund any short-delivery difference to the buyer.
  const payableUgx = Math.min(subtotalUgx, Math.max(0, variance.payableUgx));
  const buyerRefundUgx = Math.max(0, subtotalUgx - payableUgx);
  const commissionUgx = Math.round(payableUgx * (ws.defaultCommissionPct / 100));
  const supplierNetUgx = Math.max(0, payableUgx - commissionUgx);
  const targetSupplierId = supplierUserId || String(order.supplier_id);
  const idempotencyKey = `wholesale-settle:${orderId}`;
  const postings: { ownerType: "platform" | "provider" | "customer"; ownerId: string; purpose: string; environment: typeof environment; amount: number }[] = [
    { ownerType: "platform", ownerId: "peebee", purpose: "wholesale_escrow", environment, amount: -subtotalUgx },
  ];
  if (supplierNetUgx > 0) {
    postings.push({ ownerType: "provider", ownerId: targetSupplierId, purpose: "wallet", environment, amount: supplierNetUgx });
  }
  if (commissionUgx > 0) {
    postings.push({ ownerType: "platform", ownerId: "peebee", purpose: "wholesale_commission", environment, amount: commissionUgx });
  }
  if (buyerRefundUgx > 0) {
    postings.push({ ownerType: "customer", ownerId: buyerUserId, purpose: "wallet", environment, amount: buyerRefundUgx });
  }

  const tx = await postLedgerTransaction({
    kind: "wholesale_order_settlement",
    idempotencyKey,
    environment,
    referenceType: "wholesale_order",
    referenceId: orderId,
    description: `Wholesale settlement for order ${orderId}`,
    actorId: user.sub,
    postings,
    additionalStatements: [
      {
        sql: `UPDATE wholesale_orders
              SET status = 'settled', received_qty = ?, variance_pct = ?, settled_amount_ugx = ?,
                  settlement_ledger_tx_id = ?, escrow_refund_ledger_tx_id = ?,
                  pickup_photo_key = COALESCE(?, pickup_photo_key),
                  station_photo_key = COALESCE(?, station_photo_key), updated_at = datetime('now')
              WHERE id = ?`,
        args: [
          parsed.data.receivedQty,
          variance.variancePct,
          payableUgx,
          idempotencyKey,
          buyerRefundUgx > 0 ? idempotencyKey : null,
          parsed.data.pickupPhotoKey ?? null,
          parsed.data.stationPhotoKey ?? null,
          orderId,
        ],
      },
    ],
  });
  return c.json({ status: "settled", variance, payableUgx, buyerRefundUgx, commissionUgx, supplierNetUgx, ledgerTxId: tx.id });
});

// ---------------------------------------------------------------------------
// Phase 2: Harvest Rescue Push, Pooled Group MOQs & USSD/Voice Lot Drafts
// ---------------------------------------------------------------------------

wholesaleRoutes.get("/wholesale/pools", async (c) => {
  const settings = await getWholesaleSettings();
  if (!settings.poolingEnabled) return c.json({ enabled: false, pools: [] });
  if (!(await hasTable("wholesale_pools"))) return c.json({ enabled: true, pools: [], migrationPending: true });
  const lotId = c.req.query("lotId");
  const sql = lotId
    ? "SELECT * FROM wholesale_pools WHERE lot_id = ? ORDER BY created_at DESC LIMIT 50"
    : "SELECT * FROM wholesale_pools WHERE status = 'open' ORDER BY expires_at ASC LIMIT 50";
  const res = lotId ? await db.execute({ sql, args: [lotId] }) : await db.execute(sql);
  return c.json({ enabled: true, pools: (res.rows as Row[]).map(serializePoolRow) });
});

wholesaleRoutes.post("/wholesale/pools", requireAuth, async (c) => {
  const user = c.get("user");
  const settings = await getWholesaleSettings();
  if (!settings.poolingEnabled) return c.json({ error: "Pooled MOQs are currently disabled" }, 403);
  const parsed = z.object({
    lotId: z.string().min(1),
    initialQty: z.number().int().min(1),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid pool request" }, 400);
  if (!(await hasTable("wholesale_lots")) || !(await hasTable("wholesale_pools")) || !(await hasTable("wholesale_pool_members"))) {
    return c.json({ error: "Wholesale pooling not migrated" }, 503);
  }

  const lotRes = await db.execute({ sql: "SELECT * FROM wholesale_lots WHERE id = ? AND active = 1 LIMIT 1", args: [parsed.data.lotId] });
  const lotRow = lotRes.rows[0] as Row | undefined;
  if (!lotRow) return c.json({ error: "Lot not found" }, 404);
  if (Number(lotRow.pool_eligible ?? 0) !== 1) return c.json({ error: "Lot is not eligible for pooled MOQ" }, 400);

  const lot = serializeLotRow(lotRow, await serializationOpts());
  const poolId = newId("wpool");
  const targetQty = Math.max(lot.moqQty, parsed.data.initialQty);
  const expiresAt = new Date(Date.now() + settings.poolWindowHours * 3600_000).toISOString();
  const amountUgx = parsed.data.initialQty * lot.effectiveUnitPriceUgx;
  const environment = await getPlatformEnvironment();
  const balance = await ledgerBalance({ ownerType: "customer", ownerId: user.sub, purpose: "wallet", environment });
  if (balance < amountUgx) {
    return c.json({ error: "Insufficient wallet balance for pool pledge.", balanceUgx: balance, requiredUgx: amountUgx }, 402);
  }
  const memberId = newId("wpm");

  await postLedgerTransaction({
    kind: "wholesale_pool_pledge",
    idempotencyKey: `wholesale-pool-pledge:${memberId}`,
    environment,
    referenceType: "wholesale_pool",
    referenceId: poolId,
    description: `Pooled MOQ pledge for lot ${lot.id}`,
    actorId: user.sub,
    postings: [
      { ownerType: "customer", ownerId: user.sub, purpose: "wallet", environment, amount: -amountUgx },
      { ownerType: "platform", ownerId: "peebee", purpose: "wholesale_escrow", environment, amount: amountUgx },
    ],
    additionalStatements: [
      {
        sql: `INSERT INTO wholesale_pools (id, lot_id, target_qty, pledged_qty, unit_price_ugx, status, expires_at, created_by_user_id)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [poolId, lot.id, targetQty, parsed.data.initialQty, lot.effectiveUnitPriceUgx, parsed.data.initialQty >= targetQty ? "filled" : "open", expiresAt, user.sub],
      },
      {
        sql: `INSERT INTO wholesale_pool_members (id, pool_id, buyer_user_id, qty, amount_ugx, escrow_ledger_tx_id, status)
              VALUES (?, ?, ?, ?, ?, ?, 'pledged')`,
        args: [memberId, poolId, user.sub, parsed.data.initialQty, amountUgx, `wholesale-pool-pledge:${memberId}`],
      },
    ],
  });

  return c.json({ id: poolId, targetQty, pledgedQty: parsed.data.initialQty, expiresAt }, 201);
});

wholesaleRoutes.post("/wholesale/pools/:id/join", requireAuth, async (c) => {
  const user = c.get("user");
  const poolId = c.req.param("id") as string;
  const settings = await getWholesaleSettings();
  if (!settings.poolingEnabled) return c.json({ error: "Pooled MOQs are currently disabled" }, 403);
  const parsed = z.object({ qty: z.number().int().min(1) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid pledge qty" }, 400);
  if (!(await hasTable("wholesale_pools")) || !(await hasTable("wholesale_pool_members"))) {
    return c.json({ error: "Wholesale pooling not migrated" }, 503);
  }

  const pRes = await db.execute({ sql: "SELECT * FROM wholesale_pools WHERE id = ? LIMIT 1", args: [poolId] });
  const pool = pRes.rows[0] as Row | undefined;
  if (!pool) return c.json({ error: "Pool not found" }, 404);
  if (String(pool.status) !== "open") return c.json({ error: "Pool is no longer open" }, 400);
  if (Date.parse(String(pool.expires_at ?? "")) <= Date.now()) {
    return c.json({ error: "Pool has expired and can no longer be joined" }, 400);
  }

  const amountUgx = parsed.data.qty * Math.round(Number(pool.unit_price_ugx ?? 0));
  const environment = await getPlatformEnvironment();
  const balance = await ledgerBalance({ ownerType: "customer", ownerId: user.sub, purpose: "wallet", environment });
  if (balance < amountUgx) {
    return c.json({ error: "Insufficient wallet balance for pool pledge.", balanceUgx: balance, requiredUgx: amountUgx }, 402);
  }
  const memberId = newId("wpm");

  await postLedgerTransaction({
    kind: "wholesale_pool_pledge",
    idempotencyKey: `wholesale-pool-pledge:${memberId}`,
    environment,
    referenceType: "wholesale_pool",
    referenceId: poolId,
    description: `Join wholesale pool ${poolId}`,
    actorId: user.sub,
    postings: [
      { ownerType: "customer", ownerId: user.sub, purpose: "wallet", environment, amount: -amountUgx },
      { ownerType: "platform", ownerId: "peebee", purpose: "wholesale_escrow", environment, amount: amountUgx },
    ],
    additionalStatements: [
      {
        sql: `INSERT INTO wholesale_pool_members (id, pool_id, buyer_user_id, qty, amount_ugx, escrow_ledger_tx_id, status)
              VALUES (?, ?, ?, ?, ?, ?, 'pledged')`,
        args: [memberId, poolId, user.sub, parsed.data.qty, amountUgx, `wholesale-pool-pledge:${memberId}`],
      },
      {
        sql: `UPDATE wholesale_pools
              SET pledged_qty = pledged_qty + ?,
                  status = CASE WHEN pledged_qty + ? >= target_qty THEN 'filled' ELSE 'open' END,
                  updated_at = datetime('now')
              WHERE id = ? AND status = 'open'`,
        args: [parsed.data.qty, parsed.data.qty, poolId],
      },
    ],
  });

  const refreshed = await db.execute({ sql: "SELECT pledged_qty, status FROM wholesale_pools WHERE id = ? LIMIT 1", args: [poolId] });
  const latest = refreshed.rows[0] as Row | undefined;
  return c.json({ poolId, pledgedQty: Number(latest?.pledged_qty ?? 0), status: String(latest?.status ?? "open") });
});

wholesaleRoutes.post("/wholesale/drafts", requireAuth, async (c) => {
  const user = c.get("user");
  const settings = await getWholesaleSettings();
  if (!settings.ussdVoicePostingEnabled) return c.json({ error: "USSD/voice lot posting is currently disabled" }, 403);
  const parsed = z.object({
    channel: z.enum(["ussd", "voice"]).default("ussd"),
    rawText: z.string().max(400).optional(),
    voiceNoteKey: z.string().max(300).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid draft payload" }, 400);

  if (!(await hasTable("wholesale_suppliers"))) return c.json({ error: "Wholesale not migrated" }, 503);
  const supCheck = await db.execute({ sql: "SELECT id FROM wholesale_suppliers WHERE user_id = ? LIMIT 1", args: [user.sub] });
  if (!supCheck.rows[0]) return c.json({ error: "Supplier profile required to stage lot drafts." }, 403);

  const res = await createLotDraft({
    supplierUserId: user.sub,
    channel: parsed.data.channel,
    rawText: parsed.data.rawText,
    voiceNoteKey: parsed.data.voiceNoteKey,
  });
  if (!res.ok) return c.json({ error: res.error }, 400);
  return c.json(res, 201);
});

wholesaleRoutes.post("/wholesale/drafts/:id/publish", requireAuth, async (c) => {
  const user = c.get("user");
  const draftId = c.req.param("id") as string;
  if (!(await hasTable("wholesale_lot_drafts")) || !(await hasTable("wholesale_lots")) || !(await hasTable("wholesale_suppliers"))) {
    return c.json({ error: "Wholesale not migrated" }, 503);
  }
  const draftRes = await db.execute({ sql: "SELECT * FROM wholesale_lot_drafts WHERE id = ? LIMIT 1", args: [draftId] });
  const draft = draftRes.rows[0] as Row | undefined;
  if (!draft) return c.json({ error: "Draft not found" }, 404);
  if (String(draft.supplier_user_id) !== user.sub && user.role !== "admin") {
    return c.json({ error: "Forbidden" }, 403);
  }
  if (String(draft.status) !== "pending") return c.json({ error: "Draft already processed" }, 400);

  const supRes = await db.execute({ sql: "SELECT id, status FROM wholesale_suppliers WHERE user_id = ? LIMIT 1", args: [String(draft.supplier_user_id)] });
  const sup = supRes.rows[0] as Row | undefined;
  if (!sup || String(sup.status) !== "approved") {
    return c.json({ error: "Approved supplier profile required to publish draft" }, 403);
  }
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(String(draft.parsed_json ?? "{}"));
  } catch {
    return c.json({ error: "Corrupted draft payload" }, 400);
  }
  const unitRaw = String(parsed.unit ?? "");
  if (!isWholesaleUnitId(unitRaw)) return c.json({ error: "Invalid draft unit" }, 400);

  const lotId = newId("wlot");
  await db.execute({
    sql: `INSERT INTO wholesale_lots
          (id, supplier_id, title, category, unit, base_price_ugx, moq_qty, available_qty, district, freshness_tier, active)
          VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 1)`,
    args: [
      lotId,
      String(sup.id),
      String(parsed.title ?? "Wholesale lot"),
      String(parsed.category ?? "produce"),
      unitRaw,
      Math.max(100, Math.round(Number(parsed.priceUgx ?? 0))),
      Math.max(1, Math.floor(Number(parsed.qty ?? 1))),
      String(parsed.district ?? ""),
      String(parsed.freshnessTier ?? "standard"),
    ],
  });
  await db.execute({
    sql: "UPDATE wholesale_lot_drafts SET status = 'published', published_lot_id = ?, updated_at = datetime('now') WHERE id = ?",
    args: [lotId, draftId],
  });
  return c.json({ ok: true, lotId });
});

// ---------------------------------------------------------------------------
// Phase 3: Intercity Regional Bus Corridors & Per-Leg Settlement
// ---------------------------------------------------------------------------

wholesaleRoutes.get("/wholesale/corridors", async (c) => {
  const settings = await getWholesaleSettings();
  if (!settings.intercityBusRelayEnabled) return c.json({ enabled: false, corridors: [] });
  const corridors = await listBusCorridors({ activeOnly: true });
  return c.json({ enabled: true, corridors });
});

wholesaleRoutes.post("/wholesale/corridors/quote", async (c) => {
  const settings = await getWholesaleSettings();
  if (!settings.intercityBusRelayEnabled) return c.json({ error: "Intercity bus relay is currently disabled" }, 403);
  const parsed = z.object({
    corridorId: z.string().min(1),
    weightKg: z.number().min(1).max(5000),
    shelfLifeHours: z.number().min(1).max(8760),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid corridor quote" }, 400);
  const quote = await quoteBusCorridor(parsed.data);
  if (!quote) return c.json({ error: "Corridor not found" }, 404);
  return c.json(quote);
});

wholesaleRoutes.post("/wholesale/relay-legs/:legId/handoff", requireAuth, async (c) => {
  const user = c.get("user");
  const legId = c.req.param("legId") as string;
  const parsed = z.object({
    handoffPin: z.string().length(4),
    handoffPhotoKey: z.string().max(300).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid handoff payload" }, 400);

  const environment = await getPlatformEnvironment();
  const res = await settleWholesaleRelayLeg({
    legId,
    handoffPin: parsed.data.handoffPin,
    handoffPhotoKey: parsed.data.handoffPhotoKey,
    handlerUserId: user.sub,
    environment,
    actorId: user.sub,
  });
  if (!res.ok) return c.json({ error: res.error }, 400);
  return c.json(res);
});

// ---------------------------------------------------------------------------
// Admin Endpoints (Phases 1, 2 & 3)
// ---------------------------------------------------------------------------

wholesaleRoutes.get("/wholesale/admin/overview", requireAuth, requirePermission("settings.manage"), async (c) => {
  const [settings, categories, corridors] = await Promise.all([
    getWholesaleSettings(),
    listCategoryRules(),
    listBusCorridors(),
  ]);
  const [suppliersRows, certsRows, poolsRows, draftsRows] = await Promise.all([
    (await hasTable("wholesale_suppliers"))
      ? db.execute("SELECT * FROM wholesale_suppliers ORDER BY created_at DESC LIMIT 100").then((r) => r.rows as Row[])
      : Promise.resolve([] as Row[]),
    (await hasTable("wholesale_cert_approvals"))
      ? db.execute("SELECT * FROM wholesale_cert_approvals ORDER BY created_at DESC LIMIT 100").then((r) => r.rows as Row[])
      : Promise.resolve([] as Row[]),
    (await hasTable("wholesale_pools"))
      ? db.execute("SELECT * FROM wholesale_pools ORDER BY created_at DESC LIMIT 100").then((r) => r.rows as Row[])
      : Promise.resolve([] as Row[]),
    (await hasTable("wholesale_lot_drafts"))
      ? db.execute("SELECT * FROM wholesale_lot_drafts ORDER BY created_at DESC LIMIT 100").then((r) => r.rows as Row[])
      : Promise.resolve([] as Row[]),
  ]);
  return c.json({
    settings,
    categories,
    suppliers: suppliersRows,
    certs: certsRows,
    pools: poolsRows.map(serializePoolRow),
    drafts: draftsRows,
    corridors,
  });
});

wholesaleRoutes.patch("/wholesale/admin/settings", requireAuth, requirePermission("settings.manage"), async (c) => {
  const parsed = settingsPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid settings patch", issues: parsed.error.issues }, 400);
  await setWholesaleSettings(parsed.data);
  return c.json({ settings: await getWholesaleSettings() });
});

wholesaleRoutes.patch("/wholesale/admin/suppliers/:id", requireAuth, requirePermission("settings.manage"), async (c) => {
  const id = c.req.param("id") as string;
  const parsed = z.object({
    status: z.enum(["pending", "approved", "suspended"]).optional(),
    qualityVerified: z.boolean().optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid supplier patch" }, 400);
  if (!(await hasTable("wholesale_suppliers"))) return c.json({ error: "Wholesale not migrated" }, 503);

  const updates: string[] = ["updated_at = datetime('now')"];
  const args: (string | number)[] = [];
  if (parsed.data.status != null) {
    updates.push("status = ?");
    args.push(parsed.data.status);
  }
  if (parsed.data.qualityVerified != null) {
    updates.push("quality_verified = ?");
    args.push(parsed.data.qualityVerified ? 1 : 0);
  }
  args.push(id);
  const updated = await db.execute({ sql: `UPDATE wholesale_suppliers SET ${updates.join(", ")} WHERE id = ?`, args });
  if ((updated.rowsAffected ?? 0) === 0) return c.json({ error: "Supplier not found" }, 404);
  return c.json({ ok: true });
});

wholesaleRoutes.patch("/wholesale/admin/categories/:id", requireAuth, requirePermission("settings.manage"), async (c) => {
  const id = c.req.param("id") as string;
  const parsed = z.object({
    minOrderQty: z.number().int().min(1).max(10000).optional(),
    minOrderValueUgx: z.number().int().min(0).optional(),
    allowRelay: z.boolean().optional(),
    requiresQualityCert: z.boolean().optional(),
    defaultShelfLifeHours: z.number().int().min(6).max(8760).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid category rule patch" }, 400);
  if (!(await hasTable("wholesale_category_rules"))) return c.json({ error: "Wholesale not migrated" }, 503);

  const updates: string[] = ["updated_at = datetime('now')"];
  const args: (string | number)[] = [];
  const d = parsed.data;
  if (d.minOrderQty != null) { updates.push("min_order_qty = ?"); args.push(d.minOrderQty); }
  if (d.minOrderValueUgx != null) { updates.push("min_order_value_ugx = ?"); args.push(d.minOrderValueUgx); }
  if (d.allowRelay != null) { updates.push("allow_relay = ?"); args.push(d.allowRelay ? 1 : 0); }
  if (d.requiresQualityCert != null) { updates.push("requires_quality_cert = ?"); args.push(d.requiresQualityCert ? 1 : 0); }
  if (d.defaultShelfLifeHours != null) { updates.push("default_shelf_life_hours = ?"); args.push(d.defaultShelfLifeHours); }
  args.push(id);
  const updated = await db.execute({ sql: `UPDATE wholesale_category_rules SET ${updates.join(", ")} WHERE id = ?`, args });
  if ((updated.rowsAffected ?? 0) === 0) return c.json({ error: "Category rule not found" }, 404);
  return c.json({ ok: true });
});

wholesaleRoutes.patch("/wholesale/admin/certs/:id", requireAuth, requirePermission("settings.manage"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id") as string;
  const parsed = z.object({
    status: z.enum(["approved", "rejected", "expired"]),
    reviewNote: z.string().max(400).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid cert review" }, 400);
  if (!(await hasTable("wholesale_cert_approvals"))) return c.json({ error: "Wholesale not migrated" }, 503);

  const updated = await db.execute({
    sql: `UPDATE wholesale_cert_approvals
          SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = datetime('now')
          WHERE id = ?`,
    args: [parsed.data.status, parsed.data.reviewNote ?? null, user.sub, id],
  });
  if ((updated.rowsAffected ?? 0) === 0) return c.json({ error: "Certification not found" }, 404);
  if (parsed.data.status === "approved" && (await hasTable("wholesale_suppliers"))) {
    const certRes = await db.execute({ sql: "SELECT supplier_id FROM wholesale_cert_approvals WHERE id = ? LIMIT 1", args: [id] });
    const supId = (certRes.rows[0] as Row | undefined)?.supplier_id;
    if (supId) {
      await db.execute({ sql: "UPDATE wholesale_suppliers SET quality_verified = 1, updated_at = datetime('now') WHERE id = ?", args: [String(supId)] });
    }
  }
  return c.json({ ok: true });
});

wholesaleRoutes.post("/wholesale/admin/lots/:id/rescue-push", requireAuth, requirePermission("settings.manage"), async (c) => {
  const lotId = c.req.param("id") as string;
  const result = await dispatchHarvestRescueAlerts(lotId);
  return c.json(result);
});

wholesaleRoutes.post("/wholesale/admin/pools/:id/refund", requireAuth, requirePermission("settings.manage"), async (c) => {
  const user = c.get("user");
  const poolId = c.req.param("id") as string;
  const environment = await getPlatformEnvironment();
  const result = await refundExpiredPool(poolId, environment, user.sub);
  return c.json(result);
});

wholesaleRoutes.post("/wholesale/admin/corridors", requireAuth, requirePermission("settings.manage"), async (c) => {
  const parsed = z.object({
    code: z.string().min(2).max(32),
    name: z.string().min(2).max(120),
    originDistrict: z.string().min(2).max(80),
    destinationDistrict: z.string().min(2).max(80),
    operatorName: z.string().min(2).max(120),
    distanceKm: z.number().min(1).max(1500),
    avgSpeedKmh: z.number().min(10).max(120).default(45),
    dwellHours: z.number().min(0).max(48).default(4),
    maxPayloadKg: z.number().min(50).max(20000).default(1500),
    baseFeeUgx: z.number().int().min(0).default(15000),
    perKgFeeUgx: z.number().int().min(0).default(300),
    active: z.boolean().default(true),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid corridor payload" }, 400);
  if (!(await hasTable("wholesale_bus_corridors"))) return c.json({ error: "Wholesale not migrated" }, 503);

  const id = newId("wcor");
  const d = parsed.data;
  await db.execute({
    sql: `INSERT INTO wholesale_bus_corridors
          (id, code, name, origin_district, destination_district, operator_name, distance_km, avg_speed_kmh,
           dwell_hours, max_payload_kg, base_fee_ugx, per_kg_fee_ugx, active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, d.code, d.name, d.originDistrict, d.destinationDistrict, d.operatorName, d.distanceKm, d.avgSpeedKmh, d.dwellHours, d.maxPayloadKg, d.baseFeeUgx, d.perKgFeeUgx, d.active ? 1 : 0],
  });
  return c.json({ id }, 201);
});
