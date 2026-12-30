import { db } from "../db/client.js";
import { hasColumn, hasTable } from "../lib/schema.js";

export type SizeClass = "small" | "medium" | "bulky" | "oversize";
export type VehicleTier = "boda" | "car" | "pickup" | "truck";

export const VEHICLE_TIER_RANK: Record<VehicleTier, number> = {
  boda: 0,
  car: 1,
  pickup: 2,
  truck: 3,
};

const VEHICLE_TIER_LABEL: Record<VehicleTier, string> = {
  boda: "Boda delivery",
  car: "Car delivery",
  pickup: "Pickup delivery",
  truck: "Truck delivery",
};

/** Default payload ceilings aligned with Peebee Move cargo categories when DB rows omit max_payload_kg. */
const DEFAULT_TIER_MAX_KG: Record<VehicleTier, number> = {
  boda: 25,
  car: 150,
  pickup: 1000,
  truck: 5000,
};

export interface CartItemDeliverySpec {
  productId: string;
  quantity: number;
  weightKg?: number | null;
  sizeClass?: SizeClass | null;
  requiresVehicle?: VehicleTier | null;
}

export interface CartVehicleRequirement {
  /** True when the cart has any bulky/oversize item or explicit requires_vehicle flag. */
  isBulkyOrRestricted: boolean;
  totalWeightKg: number;
  requiredVehicle: VehicleTier;
  requiredVehicleLabel: string;
  reasons: string[];
}

function tierByRank(rank: number): VehicleTier {
  if (rank >= 3) return "truck";
  if (rank === 2) return "pickup";
  if (rank === 1) return "car";
  return "boda";
}

function normalizeSizeClass(raw: unknown): SizeClass | null {
  const val = String(raw ?? "").trim().toLowerCase();
  return val === "small" || val === "medium" || val === "bulky" || val === "oversize" ? val : null;
}

function normalizeVehicleTier(raw: unknown): VehicleTier | null {
  const val = String(raw ?? "").trim().toLowerCase();
  return val === "boda" || val === "car" || val === "pickup" || val === "truck" ? val : null;
}

/**
 * Computes the minimum required delivery vehicle tier for a cart.
 * Non-bulky carts without explicit `requires_vehicle` return `isBulkyOrRestricted: false`
 * so existing delivery pricing and dispatch for other verticals remain unchanged.
 */
export function assessCartVehicleRequirement(items: CartItemDeliverySpec[]): CartVehicleRequirement {
  let maxRank = 0;
  let totalWeightKg = 0;
  let isBulkyOrRestricted = false;
  const reasons: string[] = [];

  for (const item of items) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const unitWeight = item.weightKg != null && Number.isFinite(Number(item.weightKg)) ? Math.max(0, Number(item.weightKg)) : 0;
    totalWeightKg += unitWeight * qty;

    const reqVehicle = normalizeVehicleTier(item.requiresVehicle);
    if (reqVehicle) {
      isBulkyOrRestricted = true;
      const rank = VEHICLE_TIER_RANK[reqVehicle];
      if (rank > maxRank) maxRank = rank;
      reasons.push(`Item requires at least a ${reqVehicle}.`);
    }

    const sizeClass = normalizeSizeClass(item.sizeClass);
    if (sizeClass === "oversize") {
      isBulkyOrRestricted = true;
      if (VEHICLE_TIER_RANK.truck > maxRank) maxRank = VEHICLE_TIER_RANK.truck;
      reasons.push("Oversize item requires a truck.");
    } else if (sizeClass === "bulky") {
      isBulkyOrRestricted = true;
      if (VEHICLE_TIER_RANK.pickup > maxRank) maxRank = VEHICLE_TIER_RANK.pickup;
      reasons.push("Bulky item requires at least a pickup.");
    }
  }

  if (isBulkyOrRestricted) {
    if (totalWeightKg > DEFAULT_TIER_MAX_KG.pickup) {
      if (VEHICLE_TIER_RANK.truck > maxRank) maxRank = VEHICLE_TIER_RANK.truck;
      reasons.push(`Total weight (${Math.round(totalWeightKg * 10) / 10} kg) requires a truck.`);
    } else if (totalWeightKg > DEFAULT_TIER_MAX_KG.car) {
      if (VEHICLE_TIER_RANK.pickup > maxRank) maxRank = VEHICLE_TIER_RANK.pickup;
      reasons.push(`Total weight (${Math.round(totalWeightKg * 10) / 10} kg) requires at least a pickup.`);
    } else if (totalWeightKg > DEFAULT_TIER_MAX_KG.boda) {
      if (VEHICLE_TIER_RANK.car > maxRank) maxRank = VEHICLE_TIER_RANK.car;
      reasons.push(`Total weight (${Math.round(totalWeightKg * 10) / 10} kg) requires at least a car.`);
    }
  }

  const requiredVehicle = tierByRank(maxRank);
  return {
    isBulkyOrRestricted,
    totalWeightKg: Math.round(totalWeightKg * 10) / 10,
    requiredVehicle,
    requiredVehicleLabel: VEHICLE_TIER_LABEL[requiredVehicle],
    reasons: [...new Set(reasons)],
  };
}

/**
 * Loads bulky/vehicle metadata from `store_products` when migration 0374 columns exist,
 * returning an un-restricted requirement if the migration is not applied yet.
 */
export async function assessStoredCartVehicleRequirement(
  items: Array<{ productId: string; quantity: number }>,
): Promise<CartVehicleRequirement> {
  if (!items.length) {
    return assessCartVehicleRequirement([]);
  }
  const [hasWeight, hasSize, hasReq] = await Promise.all([
    hasColumn("store_products", "weight_kg"),
    hasColumn("store_products", "size_class"),
    hasColumn("store_products", "requires_vehicle"),
  ]);
  if (!hasWeight && !hasSize && !hasReq) {
    return assessCartVehicleRequirement([]);
  }
  const ids = [...new Set(items.map((i) => i.productId))];
  const placeholders = ids.map(() => "?").join(",");
  const cols = [
    "id",
    hasWeight ? "weight_kg" : "NULL AS weight_kg",
    hasSize ? "size_class" : "NULL AS size_class",
    hasReq ? "requires_vehicle" : "NULL AS requires_vehicle",
  ].join(", ");
  const res = await db.execute({
    sql: `SELECT ${cols} FROM store_products WHERE id IN (${placeholders})`,
    args: ids,
  });
  const byId = new Map<string, Record<string, unknown>>();
  for (const row of res.rows as Record<string, unknown>[]) {
    byId.set(String(row.id), row);
  }
  const specs: CartItemDeliverySpec[] = items.map((item) => {
    const row = byId.get(item.productId);
    return {
      productId: item.productId,
      quantity: item.quantity,
      weightKg: row?.weight_kg != null ? Number(row.weight_kg) : null,
      sizeClass: normalizeSizeClass(row?.size_class),
      requiresVehicle: normalizeVehicleTier(row?.requires_vehicle),
    };
  });
  return assessCartVehicleRequirement(specs);
}

export interface MatchingVehicleCategory {
  id: string;
  name: string;
  kind: string;
  maxPayloadKg: number | null;
}

function categoryTierRank(row: Record<string, unknown>): number {
  const name = `${String(row.id ?? "")} ${String(row.name ?? "")}`.toLowerCase();
  const maxPayload = row.max_payload_kg != null ? Number(row.max_payload_kg) : null;
  if (maxPayload != null && Number.isFinite(maxPayload)) {
    if (maxPayload >= 2000 || name.includes("truck") || name.includes("lorry") || name.includes("canter")) return 3;
    if (maxPayload >= 500 || name.includes("pickup") || name.includes("van") || name.includes("cargo")) return 2;
    if (maxPayload >= 100) return 1;
    return 0;
  }
  if (name.includes("truck") || name.includes("lorry") || name.includes("canter") || name.includes("box")) return 3;
  if (name.includes("pickup") || name.includes("van") || name.includes("cargo")) return 2;
  if (name.includes("car") || name.includes("sedan") || name.includes("hatch") || name.includes("suv")) return 1;
  return 0;
}

/**
 * Reuses the existing `vehicle_categories` table (from Peebee Move / Car) to find active
 * vehicle categories capable of carrying a bulky/restricted hardware cart.
 */
export async function findMatchingVehicleCategories(
  req: CartVehicleRequirement,
): Promise<MatchingVehicleCategory[]> {
  if (!(await hasTable("vehicle_categories"))) return [];
  const hasMaxPayload = await hasColumn("vehicle_categories", "max_payload_kg");
  const res = await db.execute({
    sql: `SELECT id, name, kind${hasMaxPayload ? ", max_payload_kg" : ", NULL AS max_payload_kg"}
          FROM vehicle_categories
          WHERE active = 1`,
    args: [],
  });
  const minRank = VEHICLE_TIER_RANK[req.requiredVehicle];
  const matches: MatchingVehicleCategory[] = [];
  for (const row of res.rows as Record<string, unknown>[]) {
    const rank = categoryTierRank(row);
    const maxPayload = row.max_payload_kg != null ? Number(row.max_payload_kg) : null;
    if (rank < minRank) continue;
    if (req.totalWeightKg > 0 && maxPayload != null && Number.isFinite(maxPayload) && maxPayload < req.totalWeightKg) {
      continue;
    }
    matches.push({
      id: String(row.id),
      name: String(row.name),
      kind: String(row.kind ?? "cargo"),
      maxPayloadKg: maxPayload,
    });
  }
  return matches;
}

export function formatDeliveryVehicleLabels(types: unknown): string[] {
  let list: string[] = [];
  if (Array.isArray(types)) {
    list = types.map((t) => String(t).trim().toLowerCase());
  } else if (typeof types === "string" && types.trim()) {
    try {
      const parsed = JSON.parse(types);
      if (Array.isArray(parsed)) list = parsed.map((t) => String(t).trim().toLowerCase());
    } catch {
      list = types.split(",").map((t) => t.trim().toLowerCase());
    }
  }
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const raw of list) {
    const tier = normalizeVehicleTier(raw);
    if (tier && !seen.has(tier)) {
      seen.add(tier);
      labels.push(VEHICLE_TIER_LABEL[tier]);
    }
  }
  return labels.length ? labels : [VEHICLE_TIER_LABEL.boda];
}
