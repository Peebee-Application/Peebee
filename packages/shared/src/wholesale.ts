/**
 * Peebee Wholesale Marketplace (`buy.wholesale`) — Phases 1, 2 & 3 shared types and pure helpers.
 *
 * Strictly private-sector bulk trade domain: canonical trade units, MOQ evaluation,
 * weight/perishability delivery gating, implied per-kg/per-L pricing, tier breaks,
 * Harvest Rescue markdowns, Pooled Group MOQs, USSD/voice lot drafts, and intercity
 * regional bus corridor transit calculations.
 */

export type WholesaleUnitId =
  | "bunch"
  | "cluster"
  | "crate"
  | "box"
  | "basin_30kg"
  | "sack_50kg"
  | "sack_100kg"
  | "bag_25kg"
  | "bag_50kg"
  | "jerrycan_10l"
  | "jerrycan_20l"
  | "carton"
  | "bale";

export type WholesaleUnitSpec = {
  id: WholesaleUnitId;
  label: string;
  shortLabel: string;
  measure: "kg" | "l";
  approxQuantity: number;
  categoryHint: "produce" | "grains" | "liquids" | "packaged" | "dry_goods";
};

export const WHOLESALE_UNITS: readonly WholesaleUnitSpec[] = [
  { id: "bunch", label: "Bunch", shortLabel: "bunch", measure: "kg", approxQuantity: 15, categoryHint: "produce" },
  { id: "cluster", label: "Cluster", shortLabel: "cluster", measure: "kg", approxQuantity: 8, categoryHint: "produce" },
  { id: "crate", label: "Crate", shortLabel: "crate", measure: "kg", approxQuantity: 25, categoryHint: "produce" },
  { id: "box", label: "Box", shortLabel: "box", measure: "kg", approxQuantity: 20, categoryHint: "produce" },
  { id: "basin_30kg", label: "Basin (30 kg)", shortLabel: "30kg basin", measure: "kg", approxQuantity: 30, categoryHint: "produce" },
  { id: "sack_50kg", label: "Sack (50 kg)", shortLabel: "50kg sack", measure: "kg", approxQuantity: 50, categoryHint: "grains" },
  { id: "sack_100kg", label: "Sack (100 kg)", shortLabel: "100kg sack", measure: "kg", approxQuantity: 100, categoryHint: "grains" },
  { id: "bag_25kg", label: "Bag (25 kg)", shortLabel: "25kg bag", measure: "kg", approxQuantity: 25, categoryHint: "grains" },
  { id: "bag_50kg", label: "Bag (50 kg)", shortLabel: "50kg bag", measure: "kg", approxQuantity: 50, categoryHint: "grains" },
  { id: "jerrycan_10l", label: "Jerrycan (10 L)", shortLabel: "10L jcan", measure: "l", approxQuantity: 10, categoryHint: "liquids" },
  { id: "jerrycan_20l", label: "Jerrycan (20 L)", shortLabel: "20L jcan", measure: "l", approxQuantity: 20, categoryHint: "liquids" },
  { id: "carton", label: "Carton", shortLabel: "carton", measure: "kg", approxQuantity: 12, categoryHint: "packaged" },
  { id: "bale", label: "Bale", shortLabel: "bale", measure: "kg", approxQuantity: 45, categoryHint: "dry_goods" },
] as const;

export const WHOLESALE_UNIT_MAP: Record<WholesaleUnitId, WholesaleUnitSpec> = Object.fromEntries(
  WHOLESALE_UNITS.map((u) => [u.id, u]),
) as Record<WholesaleUnitId, WholesaleUnitSpec>;

export function isWholesaleUnitId(value: string): value is WholesaleUnitId {
  return value in WHOLESALE_UNIT_MAP;
}

export type WholesaleSupplierType = "farm" | "aggregator" | "distributor" | "wholesaler" | "processor";
export type WholesalePerishability = "ambient" | "semi_perishable" | "perishable" | "highly_perishable";
export type WholesaleDeliveryMode = "direct_vehicle" | "matatu_relay" | "bus_relay" | "pickup_only";
export type WholesaleFreshnessTier = "standard" | "fresh_today" | "harvest_rescue" | "clearance";
export type WholesaleCertStatus = "pending" | "approved" | "rejected" | "expired";
export type WholesaleOrderStatus =
  | "quoted"
  | "escrow_funded"
  | "preparing"
  | "in_transit"
  | "delivered"
  | "settled"
  | "cancelled"
  | "disputed";
export type WholesalePoolStatus = "open" | "filled" | "ordered" | "expired" | "refunded";
export type WholesaleRelayLegType = "first_mile" | "linehaul_bus" | "last_mile";
export type WholesaleRelayLegStatus = "pending" | "handed_over" | "settled" | "cancelled";

export type WholesaleTierBreak = {
  minQty: number;
  unitPriceUgx: number;
};

export type WholesaleCategoryRule = {
  id: string;
  category: string;
  label: string;
  defaultUnit: WholesaleUnitId;
  minOrderQty: number;
  minOrderValueUgx: number;
  perishability: WholesalePerishability;
  defaultShelfLifeHours: number;
  allowRelay: boolean;
  requiresQualityCert: boolean;
  updatedAt?: string;
};

export type WholesaleSupplier = {
  id: string;
  userId: string;
  businessName: string;
  supplierType: WholesaleSupplierType;
  district: string;
  area: string | null;
  phone: string | null;
  status: "pending" | "approved" | "suspended";
  qualityVerified: boolean;
  createdAt: string;
};

export type WholesaleLot = {
  id: string;
  supplierId: string;
  supplierName?: string | null;
  supplierType?: WholesaleSupplierType;
  qualityVerified?: boolean;
  title: string;
  category: string;
  description: string | null;
  unit: WholesaleUnitId;
  unitMeasure: "kg" | "l";
  unitApproxQty: number;
  basePriceUgx: number;
  effectiveUnitPriceUgx: number;
  impliedRateUgx: number;
  impliedRateUnit: "kg" | "l";
  moqQty: number;
  availableQty: number;
  tierBreaks: WholesaleTierBreak[];
  district: string;
  originArea: string | null;
  perishability: WholesalePerishability;
  freshnessTier: WholesaleFreshnessTier;
  rescueDiscountPct: number;
  shelfLifeHours: number;
  poolEligible: boolean;
  isKitchenStaple: boolean;
  photoUrl: string | null;
  active: boolean;
  deliveryModes: WholesaleDeliveryMode[];
  createdAt: string;
  updatedAt: string;
};

export type WholesaleMoqResult = {
  ok: boolean;
  requiredQty: number;
  requiredValueUgx: number;
  actualQty: number;
  actualValueUgx: number;
  shortfallQty: number;
  shortfallValueUgx: number;
  reason: string | null;
};

export type WholesaleDeliveryAssessment = {
  totalWeightKg: number;
  eligibleModes: WholesaleDeliveryMode[];
  recommendedMode: WholesaleDeliveryMode;
  recommendedVehicleClasses: string[];
  estimatedTransitHours: number;
  relayAllowed: boolean;
  relayBlockedReason: string | null;
};

export type WholesalePool = {
  id: string;
  lotId: string;
  targetQty: number;
  pledgedQty: number;
  unitPriceUgx: number;
  status: WholesalePoolStatus;
  expiresAt: string;
  createdByUserId: string;
  createdAt: string;
  settledOrderId: string | null;
};

export type WholesalePoolProgress = {
  targetQty: number;
  pledgedQty: number;
  remainingQty: number;
  fillPct: number;
  isFilled: boolean;
  isExpired: boolean;
};

export type WholesaleUssdLotDraft = {
  rawText: string;
  category: string;
  title: string;
  unit: WholesaleUnitId;
  qty: number;
  priceUgx: number;
  district: string;
  freshnessTier: WholesaleFreshnessTier;
};

export type WholesaleBusCorridor = {
  id: string;
  code: string;
  name: string;
  originDistrict: string;
  destinationDistrict: string;
  operatorName: string;
  distanceKm: number;
  avgSpeedKmh: number;
  dwellHours: number;
  maxPayloadKg: number;
  baseFeeUgx: number;
  perKgFeeUgx: number;
  active: boolean;
};

export type WholesaleCorridorTransitCheck = {
  corridorId: string;
  linehaulHours: number;
  dwellHours: number;
  totalTransitHours: number;
  shelfLifeHours: number;
  marginHours: number;
  feasible: boolean;
  estimatedFeeUgx: number;
  blockedReason: string | null;
};

export type WholesaleRelayLegSplit = {
  legType: WholesaleRelayLegType;
  amountUgx: number;
};

export type WholesaleSettingsDto = {
  enabled: boolean;
  featuredOnBuy: boolean;
  buyNavPriority: number;
  acceptableVariancePct: number;
  relayDwellHours: number;
  certRenewalAlertDays: number;
  defaultCommissionPct: number;
  // Phase 2
  rescuePushEnabled: boolean;
  rescuePushRadiusKm: number;
  poolingEnabled: boolean;
  poolWindowHours: number;
  ussdVoicePostingEnabled: boolean;
  // Phase 3
  intercityBusRelayEnabled: boolean;
  relayPerLegSettlementEnabled: boolean;
  busDefaultDwellHours: number;
};

export const DEFAULT_WHOLESALE_SETTINGS: WholesaleSettingsDto = {
  enabled: false,
  featuredOnBuy: false,
  buyNavPriority: 6,
  acceptableVariancePct: 3,
  relayDwellHours: 2,
  certRenewalAlertDays: 90,
  defaultCommissionPct: 5,
  rescuePushEnabled: false,
  rescuePushRadiusKm: 15,
  poolingEnabled: false,
  poolWindowHours: 24,
  ussdVoicePostingEnabled: false,
  intercityBusRelayEnabled: false,
  relayPerLegSettlementEnabled: false,
  busDefaultDwellHours: 4,
};

/** Compute the implied price per kg or per L for side-by-side pack comparison. */
export function computeImpliedUnitRate(unit: WholesaleUnitId, unitPriceUgx: number): { rateUgx: number; measure: "kg" | "l" } {
  const spec = WHOLESALE_UNIT_MAP[unit];
  const safePrice = Math.max(0, Math.round(unitPriceUgx));
  const qty = spec.approxQuantity > 0 ? spec.approxQuantity : 1;
  return {
    rateUgx: Math.round(safePrice / qty),
    measure: spec.measure,
  };
}

/** Resolve the best applicable tier break price for the requested pack quantity. */
export function resolveWholesaleTierPrice(
  basePriceUgx: number,
  tierBreaks: readonly WholesaleTierBreak[] | undefined,
  qty: number,
): number {
  let resolved = Math.max(0, Math.round(basePriceUgx));
  if (!tierBreaks || tierBreaks.length === 0) return resolved;
  const sorted = [...tierBreaks].sort((a, b) => a.minQty - b.minQty);
  for (const tier of sorted) {
    if (qty >= tier.minQty && Number.isFinite(tier.unitPriceUgx) && tier.unitPriceUgx > 0) {
      resolved = Math.round(tier.unitPriceUgx);
    }
  }
  return resolved;
}

/** Harvest Rescue / Clearance markdown schedule based on remaining shelf life. */
export function computeHarvestRescueMarkdown(
  basePriceUgx: number,
  freshnessTier: WholesaleFreshnessTier,
  explicitDiscountPct = 0,
  remainingShelfLifeHours?: number | null,
): { discountPct: number; effectivePriceUgx: number } {
  let pct = Math.max(0, Math.min(70, Math.round(explicitDiscountPct)));
  if (pct === 0) {
    if (freshnessTier === "clearance") pct = 35;
    else if (freshnessTier === "harvest_rescue") pct = 20;
    else if (remainingShelfLifeHours != null && remainingShelfLifeHours <= 12) pct = 25;
    else if (remainingShelfLifeHours != null && remainingShelfLifeHours <= 24) pct = 15;
  }
  const effectivePriceUgx = Math.max(0, Math.round(basePriceUgx * (1 - pct / 100)));
  return { discountPct: pct, effectivePriceUgx };
}

/** Evaluate whether a requested quantity & order value meet the lot/category MOQ. */
export function evaluateWholesaleMoq(input: {
  qty: number;
  unitPriceUgx: number;
  moqQty: number;
  minOrderValueUgx?: number;
  availableQty?: number;
}): WholesaleMoqResult {
  const qty = Math.max(0, Math.floor(input.qty));
  const unitPrice = Math.max(0, Math.round(input.unitPriceUgx));
  const requiredQty = Math.max(1, Math.floor(input.moqQty));
  const requiredValueUgx = Math.max(0, Math.round(input.minOrderValueUgx ?? 0));
  const actualValueUgx = qty * unitPrice;

  if (input.availableQty != null && qty > input.availableQty) {
    return {
      ok: false,
      requiredQty,
      requiredValueUgx,
      actualQty: qty,
      actualValueUgx,
      shortfallQty: 0,
      shortfallValueUgx: 0,
      reason: `Only ${input.availableQty} available in this lot.`,
    };
  }

  const shortfallQty = Math.max(0, requiredQty - qty);
  const shortfallValueUgx = Math.max(0, requiredValueUgx - actualValueUgx);

  if (shortfallQty > 0) {
    return {
      ok: false,
      requiredQty,
      requiredValueUgx,
      actualQty: qty,
      actualValueUgx,
      shortfallQty,
      shortfallValueUgx,
      reason: `Minimum order is ${requiredQty} unit(s). Add ${shortfallQty} more.`,
    };
  }

  if (shortfallValueUgx > 0) {
    return {
      ok: false,
      requiredQty,
      requiredValueUgx,
      actualQty: qty,
      actualValueUgx,
      shortfallQty: 0,
      shortfallValueUgx,
      reason: `Minimum order value is UGX ${requiredValueUgx.toLocaleString()}.`,
    };
  }

  return {
    ok: true,
    requiredQty,
    requiredValueUgx,
    actualQty: qty,
    actualValueUgx,
    shortfallQty: 0,
    shortfallValueUgx: 0,
    reason: null,
  };
}

/**
 * Assess delivery eligibility for a wholesale order based on total weight,
 * perishability, distance, station dwell time, and relay settings.
 */
export function assessWholesaleDelivery(input: {
  unit: WholesaleUnitId;
  qty: number;
  distanceKm: number;
  perishability: WholesalePerishability;
  shelfLifeHours: number;
  allowRelay?: boolean;
  relayEnabled?: boolean;
  matatuSpeedKmh?: number;
  relayDwellHours?: number;
  busRelayEnabled?: boolean;
  busDwellHours?: number;
}): WholesaleDeliveryAssessment {
  const spec = WHOLESALE_UNIT_MAP[input.unit];
  const totalWeightKg = Math.max(1, Math.round(spec.approxQuantity * Math.max(1, input.qty)));
  const speedKmh = input.matatuSpeedKmh && input.matatuSpeedKmh > 0 ? input.matatuSpeedKmh : 30;
  const dwellHours = input.relayDwellHours != null && input.relayDwellHours >= 0 ? input.relayDwellHours : 2;
  const distanceKm = Math.max(0, input.distanceKm);
  const directHours = Math.max(0.5, Number((distanceKm / Math.max(speedKmh, 20)).toFixed(1)));
  const relayHours = Number((distanceKm / speedKmh + dwellHours).toFixed(1));

  const recommendedVehicleClasses: string[] = [];
  if (totalWeightKg <= 40) recommendedVehicleClasses.push("boda", "pickup");
  else if (totalWeightKg <= 300) recommendedVehicleClasses.push("cargo_van", "pickup");
  else if (totalWeightKg <= 1500) recommendedVehicleClasses.push("pickup", "box_truck");
  else recommendedVehicleClasses.push("box_truck", "heavy_truck");

  const eligibleModes: WholesaleDeliveryMode[] = ["pickup_only", "direct_vehicle"];
  let relayAllowed = false;
  let relayBlockedReason: string | null = null;

  const isVeryPerishable = input.perishability === "highly_perishable";
  if (input.allowRelay === false) {
    relayBlockedReason = "Relay is disabled for this category.";
  } else if (!input.relayEnabled) {
    relayBlockedReason = "Matatu relay is currently switched off.";
  } else if (totalWeightKg > 150) {
    relayBlockedReason = "Order exceeds 150 kg matatu relay limit; use direct vehicle or regional bus relay.";
  } else if (isVeryPerishable && relayHours > input.shelfLifeHours * 0.6) {
    relayBlockedReason = `Relay transit (~${relayHours}h incl. dwell) exceeds safe shelf-life window.`;
  } else {
    relayAllowed = true;
    eligibleModes.push("matatu_relay");
  }

  if (input.busRelayEnabled && input.allowRelay !== false && totalWeightKg <= 2000) {
    const busDwell = input.busDwellHours != null && input.busDwellHours >= 0 ? input.busDwellHours : 4;
    const busHours = Number((distanceKm / 45 + busDwell).toFixed(1));
    if (!isVeryPerishable || busHours <= input.shelfLifeHours * 0.7) {
      eligibleModes.push("bus_relay");
    }
  }

  const recommendedMode: WholesaleDeliveryMode =
    distanceKm >= 25 && relayAllowed
      ? "matatu_relay"
      : distanceKm >= 60 && eligibleModes.includes("bus_relay")
        ? "bus_relay"
        : "direct_vehicle";

  return {
    totalWeightKg,
    eligibleModes,
    recommendedMode,
    recommendedVehicleClasses,
    estimatedTransitHours: recommendedMode === "matatu_relay" ? relayHours : directHours,
    relayAllowed,
    relayBlockedReason,
  };
}

/** Validate settlement weight/value adjustment against acceptable moisture variance %. */
export function evaluateSettlementVariance(input: {
  orderedQty: number;
  receivedQty: number;
  unitPriceUgx: number;
  acceptableVariancePct: number;
}): { ok: boolean; variancePct: number; payableUgx: number; requiresReview: boolean } {
  const ordered = Math.max(0, input.orderedQty);
  const received = Math.max(0, input.receivedQty);
  const unitPrice = Math.max(0, Math.round(input.unitPriceUgx));
  const variancePct = ordered > 0 ? Number((Math.abs(ordered - received) / ordered * 100).toFixed(2)) : 0;
  const maxPct = Math.max(0, input.acceptableVariancePct);
  const payableUgx = Math.round(received * unitPrice);
  const requiresReview = variancePct > maxPct;
  return {
    ok: !requiresReview,
    variancePct,
    payableUgx,
    requiresReview,
  };
}

/** Phase 2: Evaluate progress of a Pooled Group MOQ. */
export function evaluatePoolProgress(
  pool: Pick<WholesalePool, "targetQty" | "pledgedQty" | "expiresAt">,
  nowIso = new Date().toISOString(),
): WholesalePoolProgress {
  const targetQty = Math.max(1, pool.targetQty);
  const pledgedQty = Math.max(0, pool.pledgedQty);
  const remainingQty = Math.max(0, targetQty - pledgedQty);
  const fillPct = Math.min(100, Math.round((pledgedQty / targetQty) * 100));
  const isFilled = pledgedQty >= targetQty;
  const isExpired = !isFilled && Date.parse(pool.expiresAt) <= Date.parse(nowIso);
  return { targetQty, pledgedQty, remainingQty, fillPct, isFilled, isExpired };
}

/**
 * Phase 2: Parse a compact USSD / SMS lot submission string.
 * Format: `LOT|<category>|<title>|<unit>|<qty>|<priceUgx>|<district>[|<freshness>]`
 */
export function parseUssdLotDraft(rawText: string): { ok: true; draft: WholesaleUssdLotDraft } | { ok: false; error: string } {
  const parts = rawText.trim().split("|").map((p) => p.trim());
  if (parts.length < 7 || parts[0]?.toUpperCase() !== "LOT") {
    return { ok: false, error: "Expected format: LOT|category|title|unit|qty|priceUgx|district" };
  }
  const [, category, title, unitRaw, qtyRaw, priceRaw, district, freshnessRaw] = parts;
  if (!category || !title || !district) {
    return { ok: false, error: "Category, title, and district are required." };
  }
  const unit = (unitRaw ?? "").toLowerCase();
  if (!isWholesaleUnitId(unit)) {
    return { ok: false, error: `Unknown wholesale unit: ${unitRaw}` };
  }
  const qty = Math.floor(Number(qtyRaw));
  const priceUgx = Math.round(Number(priceRaw));
  if (!Number.isFinite(qty) || qty < 1) return { ok: false, error: "Quantity must be a positive integer." };
  if (!Number.isFinite(priceUgx) || priceUgx < 100) return { ok: false, error: "Price must be at least UGX 100." };
  const freshnessNorm = (freshnessRaw ?? "standard").toLowerCase();
  const freshnessTier: WholesaleFreshnessTier =
    freshnessNorm === "rescue" || freshnessNorm === "harvest_rescue"
      ? "harvest_rescue"
      : freshnessNorm === "clearance"
        ? "clearance"
        : freshnessNorm === "fresh" || freshnessNorm === "fresh_today"
          ? "fresh_today"
          : "standard";

  return {
    ok: true,
    draft: {
      rawText: rawText.trim(),
      category: category.toLowerCase(),
      title,
      unit,
      qty,
      priceUgx,
      district,
      freshnessTier,
    },
  };
}

/** Phase 3: Compute transit feasibility and freight estimate for an intercity regional bus corridor. */
export function computeCorridorTransitCheck(input: {
  corridor: WholesaleBusCorridor;
  weightKg: number;
  shelfLifeHours: number;
  defaultDwellHours?: number;
}): WholesaleCorridorTransitCheck {
  const { corridor, weightKg, shelfLifeHours } = input;
  const speed = corridor.avgSpeedKmh > 0 ? corridor.avgSpeedKmh : 45;
  const dwellHours = corridor.dwellHours >= 0 ? corridor.dwellHours : (input.defaultDwellHours ?? 4);
  const linehaulHours = Number((corridor.distanceKm / speed).toFixed(1));
  const totalTransitHours = Number((linehaulHours + dwellHours).toFixed(1));
  const marginHours = Number((shelfLifeHours - totalTransitHours).toFixed(1));
  const estimatedFeeUgx = Math.round(corridor.baseFeeUgx + Math.max(0, weightKg) * corridor.perKgFeeUgx);

  let blockedReason: string | null = null;
  if (!corridor.active) {
    blockedReason = "Corridor is currently inactive.";
  } else if (weightKg > corridor.maxPayloadKg) {
    blockedReason = `Weight (${weightKg} kg) exceeds corridor payload limit (${corridor.maxPayloadKg} kg).`;
  } else if (totalTransitHours > shelfLifeHours * 0.75) {
    blockedReason = `Estimated transit (${totalTransitHours}h) exceeds safe shelf life (${shelfLifeHours}h).`;
  }

  return {
    corridorId: corridor.id,
    linehaulHours,
    dwellHours,
    totalTransitHours,
    shelfLifeHours,
    marginHours,
    feasible: blockedReason === null,
    estimatedFeeUgx,
    blockedReason,
  };
}

/**
 * Phase 3: Split a total relay freight fee across first-mile, linehaul bus, and last-mile legs.
 * Guarantees exact sum with zero rounding drift (remainder assigned to linehaul_bus).
 */
export function splitRelayFreightByLeg(totalFreightUgx: number): WholesaleRelayLegSplit[] {
  const total = Math.max(0, Math.round(totalFreightUgx));
  const firstMile = Math.round(total * 0.2);
  const lastMile = Math.round(total * 0.2);
  const linehaul = Math.max(0, total - firstMile - lastMile);
  return [
    { legType: "first_mile", amountUgx: firstMile },
    { legType: "linehaul_bus", amountUgx: linehaul },
    { legType: "last_mile", amountUgx: lastMile },
  ];
}
