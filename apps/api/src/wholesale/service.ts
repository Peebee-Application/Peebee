import {
  WHOLESALE_UNIT_MAP,
  assessWholesaleDelivery,
  computeHarvestRescueMarkdown,
  computeImpliedUnitRate,
  isWholesaleUnitId,
  resolveWholesaleTierPrice,
  type WholesaleCategoryRule,
  type WholesaleDeliveryAssessment,
  type WholesaleFreshnessTier,
  type WholesaleLot,
  type WholesalePerishability,
  type WholesaleSupplierType,
  type WholesaleTierBreak,
  type WholesaleUnitId,
} from "@peebee/shared";
import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { getRelaySettings } from "../relay/settings.js";
import { getWholesaleSettings } from "./settings.js";

type Row = Record<string, unknown>;

export function generateHandoverPin(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return String(1000 + (bytes[0]! % 9000));
}

export function parseTierBreaks(raw: unknown): WholesaleTierBreak[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => ({
        minQty: Math.floor(Number(item?.minQty)),
        unitPriceUgx: Math.round(Number(item?.unitPriceUgx)),
      }))
      .filter((t) => Number.isFinite(t.minQty) && t.minQty >= 1 && Number.isFinite(t.unitPriceUgx) && t.unitPriceUgx > 0)
      .sort((a, b) => a.minQty - b.minQty);
  } catch {
    return [];
  }
}

export function redactBuyerAddress(
  order: { buyer_address_type?: unknown; buyer_area?: unknown; buyer_lat?: unknown; buyer_lng?: unknown },
  isSupplierView: boolean,
): { buyerArea: string | null; buyerLat: number | null; buyerLng: number | null } {
  const addressType = String(order.buyer_address_type ?? "commercial");
  const buyerArea = order.buyer_area != null ? String(order.buyer_area) : null;
  if (isSupplierView && addressType === "private_home") {
    return { buyerArea, buyerLat: null, buyerLng: null };
  }
  return {
    buyerArea,
    buyerLat: order.buyer_lat != null ? Number(order.buyer_lat) : null,
    buyerLng: order.buyer_lng != null ? Number(order.buyer_lng) : null,
  };
}

export async function listCategoryRules(): Promise<WholesaleCategoryRule[]> {
  if (!(await hasTable("wholesale_category_rules"))) return [];
  const res = await db.execute("SELECT * FROM wholesale_category_rules ORDER BY label ASC");
  return (res.rows as Row[]).map((r) => ({
    id: String(r.id),
    category: String(r.category),
    label: String(r.label),
    defaultUnit: isWholesaleUnitId(String(r.default_unit)) ? (String(r.default_unit) as WholesaleUnitId) : "crate",
    minOrderQty: Number(r.min_order_qty ?? 1),
    minOrderValueUgx: Number(r.min_order_value_ugx ?? 0),
    perishability: String(r.perishability ?? "ambient") as WholesalePerishability,
    defaultShelfLifeHours: Number(r.default_shelf_life_hours ?? 168),
    allowRelay: Number(r.allow_relay ?? 1) === 1,
    requiresQualityCert: Number(r.requires_quality_cert ?? 0) === 1,
    updatedAt: r.updated_at ? String(r.updated_at) : undefined,
  }));
}

export async function getCategoryRule(category: string): Promise<WholesaleCategoryRule | null> {
  if (!(await hasTable("wholesale_category_rules"))) return null;
  const res = await db.execute({
    sql: "SELECT * FROM wholesale_category_rules WHERE category = ? LIMIT 1",
    args: [category],
  });
  const r = res.rows[0] as Row | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    category: String(r.category),
    label: String(r.label),
    defaultUnit: isWholesaleUnitId(String(r.default_unit)) ? (String(r.default_unit) as WholesaleUnitId) : "crate",
    minOrderQty: Number(r.min_order_qty ?? 1),
    minOrderValueUgx: Number(r.min_order_value_ugx ?? 0),
    perishability: String(r.perishability ?? "ambient") as WholesalePerishability,
    defaultShelfLifeHours: Number(r.default_shelf_life_hours ?? 168),
    allowRelay: Number(r.allow_relay ?? 1) === 1,
    requiresQualityCert: Number(r.requires_quality_cert ?? 0) === 1,
    updatedAt: r.updated_at ? String(r.updated_at) : undefined,
  };
}

export async function getEffectiveProductRule(lotId: string, category: string): Promise<{
  minOrderQty: number;
  minOrderValueUgx: number;
  allowRelay: boolean;
  shelfLifeHours: number;
}> {
  const cat = await getCategoryRule(category);
  const base = {
    minOrderQty: cat?.minOrderQty ?? 1,
    minOrderValueUgx: cat?.minOrderValueUgx ?? 0,
    allowRelay: cat?.allowRelay ?? true,
    shelfLifeHours: cat?.defaultShelfLifeHours ?? 72,
  };
  if (!(await hasTable("wholesale_product_rules"))) return base;
  const res = await db.execute({
    sql: "SELECT * FROM wholesale_product_rules WHERE lot_id = ? LIMIT 1",
    args: [lotId],
  });
  const row = res.rows[0] as Row | undefined;
  if (!row) return base;
  return {
    minOrderQty: row.override_moq_qty != null ? Number(row.override_moq_qty) : base.minOrderQty,
    minOrderValueUgx: row.override_min_order_value_ugx != null ? Number(row.override_min_order_value_ugx) : base.minOrderValueUgx,
    allowRelay: row.override_allow_relay != null ? Number(row.override_allow_relay) === 1 : base.allowRelay,
    shelfLifeHours: row.override_shelf_life_hours != null ? Number(row.override_shelf_life_hours) : base.shelfLifeHours,
  };
}

export function serializeLotRow(
  r: Row,
  opts: { relayEnabled: boolean; busRelayEnabled: boolean; matatuSpeedKmh: number; relayDwellHours: number; busDwellHours: number },
): WholesaleLot {
  const unitRaw = String(r.unit ?? "crate");
  const unit: WholesaleUnitId = isWholesaleUnitId(unitRaw) ? unitRaw : "crate";
  const spec = WHOLESALE_UNIT_MAP[unit];
  const basePriceUgx = Number(r.base_price_ugx ?? 0);
  const freshnessTier = String(r.freshness_tier ?? "standard") as WholesaleFreshnessTier;
  const rescue = computeHarvestRescueMarkdown(basePriceUgx, freshnessTier, Number(r.rescue_discount_pct ?? 0));
  const implied = computeImpliedUnitRate(unit, rescue.effectivePriceUgx);
  const perishability = String(r.perishability ?? "semi_perishable") as WholesalePerishability;
  const shelfLifeHours = Number(r.shelf_life_hours ?? 72);
  const moqQty = Math.max(1, Number(r.moq_qty ?? 1));
  const delivery = assessWholesaleDelivery({
    unit,
    qty: moqQty,
    distanceKm: 15,
    perishability,
    shelfLifeHours,
    allowRelay: true,
    relayEnabled: opts.relayEnabled,
    matatuSpeedKmh: opts.matatuSpeedKmh,
    relayDwellHours: opts.relayDwellHours,
    busRelayEnabled: opts.busRelayEnabled,
    busDwellHours: opts.busDwellHours,
  });

  return {
    id: String(r.id),
    supplierId: String(r.supplier_id),
    supplierName: r.supplier_name != null ? String(r.supplier_name) : null,
    supplierType: r.supplier_type != null ? (String(r.supplier_type) as WholesaleSupplierType) : undefined,
    qualityVerified: Number(r.quality_verified ?? 0) === 1,
    title: String(r.title),
    category: String(r.category),
    description: r.description != null ? String(r.description) : null,
    unit,
    unitMeasure: spec.measure,
    unitApproxQty: spec.approxQuantity,
    basePriceUgx,
    effectiveUnitPriceUgx: rescue.effectivePriceUgx,
    impliedRateUgx: implied.rateUgx,
    impliedRateUnit: implied.measure,
    moqQty,
    availableQty: Number(r.available_qty ?? 0),
    tierBreaks: parseTierBreaks(r.tier_breaks_json),
    district: String(r.district ?? ""),
    originArea: r.origin_area != null ? String(r.origin_area) : null,
    perishability,
    freshnessTier,
    rescueDiscountPct: rescue.discountPct,
    shelfLifeHours,
    poolEligible: Number(r.pool_eligible ?? 0) === 1,
    isKitchenStaple: Number(r.is_kitchen_staple ?? 0) === 1,
    photoUrl: r.photo_url != null ? String(r.photo_url) : null,
    active: Number(r.active ?? 1) === 1,
    deliveryModes: delivery.eligibleModes,
    createdAt: String(r.created_at ?? ""),
    updatedAt: String(r.updated_at ?? ""),
  };
}

export async function quoteWholesaleOrder(input: {
  lot: WholesaleLot;
  qty: number;
  distanceKm: number;
}): Promise<{
  unitPriceUgx: number;
  subtotalUgx: number;
  deliveryFeeUgx: number;
  commissionUgx: number;
  totalUgx: number;
  delivery: WholesaleDeliveryAssessment;
}> {
  const [ws, relay] = await Promise.all([getWholesaleSettings(), getRelaySettings()]);
  const tierPrice = resolveWholesaleTierPrice(input.lot.basePriceUgx, input.lot.tierBreaks, input.qty);
  const rescue = computeHarvestRescueMarkdown(tierPrice, input.lot.freshnessTier, input.lot.rescueDiscountPct);
  const unitPriceUgx = rescue.effectivePriceUgx;
  const subtotalUgx = unitPriceUgx * input.qty;
  const rule = await getEffectiveProductRule(input.lot.id, input.lot.category);

  const delivery = assessWholesaleDelivery({
    unit: input.lot.unit,
    qty: input.qty,
    distanceKm: input.distanceKm,
    perishability: input.lot.perishability,
    shelfLifeHours: rule.shelfLifeHours,
    allowRelay: rule.allowRelay,
    relayEnabled: relay.enabled,
    matatuSpeedKmh: relay.matatuSpeedKmh,
    relayDwellHours: ws.relayDwellHours,
    busRelayEnabled: ws.intercityBusRelayEnabled,
    busDwellHours: ws.busDefaultDwellHours,
  });

  const baseFee = delivery.totalWeightKg <= 40 ? 5000 : delivery.totalWeightKg <= 300 ? 15000 : 35000;
  const distanceFee = Math.round(Math.max(0, input.distanceKm) * (delivery.recommendedMode === "matatu_relay" ? 450 : 900));
  const deliveryFeeUgx = baseFee + distanceFee;
  const commissionUgx = Math.round(subtotalUgx * (ws.defaultCommissionPct / 100));
  const totalUgx = subtotalUgx + deliveryFeeUgx;

  return { unitPriceUgx, subtotalUgx, deliveryFeeUgx, commissionUgx, totalUgx, delivery };
}
