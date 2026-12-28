import { getStoredToken } from "./api";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

export type GroceryDirectoryMode = "supermarkets" | "shops" | "markets";

export type GrocerySettingsSummary = {
  supermarketsEnabled: boolean;
  shopsEnabled: boolean;
  marketEnabled: boolean;
  smallSellerOnboardingEnabled?: boolean;
  confirmAvailabilityEnabled?: boolean;
  directoryRadiusKm?: number;
};

export type DirectoryEntity = {
  id: string;
  slug: string;
  entityType: "supermarket" | "grocery_shop" | "market";
  name: string;
  branchLabel: string | null;
  area: string | null;
  city: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  withinCoverage: boolean;
  openStatus: "open" | "closed" | "unknown";
  inventoryMode: "stock_managed" | "confirm_availability" | "market_guide";
  claimStatus: "verified" | "unclaimed" | "candidate";
  orderingEnabled: boolean;
  imageUrl: string | null;
  minOrderAmount: number | null;
  defaultShoppingFee: number | null;
  guideCount: number | null;
  affiliatedVendorCount: number | null;
  marketDaysLabel: string | null;
  sourceNote: string | null;
  sourceDate: string | null;
};

export type DirectoryResponse = {
  mode: GroceryDirectoryMode;
  enabled: boolean;
  located: boolean;
  radiusKm: number;
  total: number;
  offset: number;
  limit: number;
  items: DirectoryEntity[];
};

export type MarketDetailGuide = {
  id: string;
  market_id: string;
  variant_id: string;
  variant_label: string;
  variety: string | null;
  size_label: string | null;
  color_label: string | null;
  ripeness_label: string | null;
  unit_label: string;
  unit_approximate: number;
  quantity_step: number;
  min_quantity: number;
  image_url: string | null;
  image_is_illustrative: number;
  quality_options_json: string | null;
  family_id: string;
  family_name: string;
  category: string;
  is_perishable: number;
  cold_chain_required: number;
  min_price_ugx: number;
  max_price_ugx: number;
  availability_signal: string;
  guide_source: string | null;
  guide_updated_at: string;
};

export type MarketDetailResponse = {
  market: {
    id: string;
    slug: string;
    name: string;
    area: string;
    city: string;
    address: string | null;
    lat: number;
    lng: number;
    default_shopping_fee: number;
    market_days_label?: string | null;
    verification_status?: string | null;
    source_note?: string | null;
    source_date?: string | null;
    image_url?: string | null;
  };
  guides: MarketDetailGuide[];
  affiliatedVendorCount: number;
  feeEstimate?: { shoppingFee: number; deliveryFee: number };
};

export class GroceriesApiError extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}

async function groceriesFetch<T>(
  path: string,
  init: RequestInit & { idempotencyKey?: string } = {},
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(init.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new GroceriesApiError(String((data as { message?: string; error?: string }).message || (data as { error?: string }).error || `Request failed (${res.status})`), (data as { error?: string }).error);
  }
  return data as T;
}

export function fetchGroceriesHome(signal?: AbortSignal) {
  return groceriesFetch<{ settings: GrocerySettingsSummary }>("/v1/groceries/home", { signal });
}

export function fetchGroceriesDirectory(
  mode: GroceryDirectoryMode,
  params: { lat?: number | null; lng?: number | null; q?: string; radiusKm?: number; limit?: number; offset?: number } = {},
  signal?: AbortSignal,
) {
  const qs = new URLSearchParams();
  if (params.lat != null && params.lng != null) {
    qs.set("lat", String(params.lat));
    qs.set("lng", String(params.lng));
  }
  if (params.q?.trim()) qs.set("q", params.q.trim());
  if (params.radiusKm) qs.set("radiusKm", String(params.radiusKm));
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.offset) qs.set("offset", String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return groceriesFetch<DirectoryResponse>(`/v1/groceries/directory/${mode}${suffix}`, { signal });
}

export function fetchMarketDetail(marketId: string, signal?: AbortSignal) {
  return groceriesFetch<MarketDetailResponse>(`/v1/groceries/markets/${encodeURIComponent(marketId)}`, { signal });
}

export function createMarketOrder(
  marketId: string,
  payload: {
    title?: string;
    items: Array<{
      variantId?: string;
      name: string;
      quantity: number;
      unitLabel?: string;
      estimatedUnitPrice: number;
      maxUnitPrice?: number;
      allowSubstitution: boolean;
      note?: string;
    }>;
    approvedBudgetUgx: number;
    expectedFees?: { shoppingFee: number; deliveryFee: number };
    destinationArea: string;
    destinationAddress?: string;
    destinationLat?: number;
    destinationLng?: number;
    allowOutsideMarket: boolean;
  },
  idempotencyKey: string,
) {
  return groceriesFetch<{
    ok: boolean;
    idempotentReplay?: boolean;
    order: { id: string; estimated_total: number; delivery_fee: number; shopping_fee?: number };
    fees: { shoppingFee: number; deliveryFee: number; approvedBudgetUgx: number; total: number };
  }>(`/v1/groceries/markets/${encodeURIComponent(marketId)}/orders`, {
    method: "POST",
    body: JSON.stringify(payload),
    idempotencyKey,
  });
}
