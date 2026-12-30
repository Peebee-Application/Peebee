import { PRACTICE_ENTEBBE, PRACTICE_ENTEBBE_PRODUCTS, PRACTICE_ENTEBBE_STORES } from "@peebee/shared/practice-entebbe";
import { haversineKm } from "@peebee/shared";

/**
 * Practice data for the Buy redesign: Hardware home/search, Buy bestsellers, and demo suitability on a few
 * medicines so the pharmacy "who is it for" flip has something to block. Browser-local only.
 */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const img = (name: string) => `/practice-buy/redesign/${name}.webp`;

type P = { id: string; store_id: string; title: string; price: number; compare_at_price?: number | null; image_url?: string | null; category_name?: string | null };
const storeName = (id: string) => PRACTICE_ENTEBBE_STORES.find((s) => s.id === id)?.name ?? HW_STORES.find((s) => s.id === id)?.name ?? "Shop";
const product = (store: string, id: string): (P & { store_name: string; storeName: string }) | null => {
  const p = ((PRACTICE_ENTEBBE_PRODUCTS[store] ?? []) as P[]).find((x) => x.id === id) ?? HW_PRODUCTS.find((x) => x.id === id);
  return p ? { ...p, store_name: storeName(store), storeName: storeName(store) } : null;
};
const pick = (list: Array<[string, string]>) => list.map(([s, id]) => product(s, id)).filter((p): p is NonNullable<typeof p> => p != null);

/*
 * Hardware practice data mirrors the Hardware backend's practice seed (apps/api/src/practice/seed-buy.ts and the
 * sandbox categories in migration 0374): same store, product and category ids, names, prices and vehicles.
 * Only the pictures differ: photos instead of the seed's line icons, so the redesigned cards have something to show.
 */
const HW_STORES = [
  { id: "prac_hw_kampala_mart", name: "Kampala Hardware Mart", slug: "kampala-hardware-mart", address: "Nasser Road & Sixth Street, Kampala", lat: 0.3136, lng: 32.5811, vehicles: ["boda", "car", "pickup", "truck"], cats: ["building-materials", "cement-aggregates", "tools", "paint"], bulky: true, image: img("hw-store") },
  { id: "prac_hw_roofings", name: "Roofings Depot Namanve", slug: "roofings-depot-namanve", address: "Namanve Industrial Park, Wakiso", lat: 0.3519, lng: 32.6908, vehicles: ["pickup", "truck"], cats: ["building-materials", "cement-aggregates"], bulky: true, image: img("hw-ironsheets") },
  { id: "prac_hw_ntinda", name: "Ntinda Hardware", slug: "ntinda-hardware", address: "Ntinda Trading Centre, Kampala", lat: 0.3526, lng: 32.6152, vehicles: ["boda", "car", "pickup"], cats: ["tools", "plumbing", "electrical", "paint"], bulky: true, image: img("hw-building") },
  { id: "prac_hw_kalerwe", name: "Kalerwe Tools", slug: "kalerwe-tools", address: "Gayaza Road, Kalerwe, Kampala", lat: 0.3512, lng: 32.5742, vehicles: ["boda", "car"], cats: ["tools", "garden", "electrical"], bulky: false, image: img("hw-tools") },
];
const VEHICLE_LABEL: Record<string, string> = { boda: "Boda", car: "Car", pickup: "Pickup", truck: "Truck" };
type HwRow = [string, string, string, number, number | null, string, string, string, number, string, string];
const HW_ROWS: HwRow[] = [
  ["prac_hwp_1", "prac_hw_kampala_mart", "Tororo Cement 50 kg", 33000, 35500, "Cement & aggregates", "hw_cat_sb_cement", "/practice-buy/products/pe_hw_1.webp", 50, "bulky", "pickup"],
  ["prac_hwp_2", "prac_hw_kampala_mart", "Hima Cement 50 kg", 34000, null, "Cement & aggregates", "hw_cat_sb_cement", img("hw-building"), 50, "bulky", "pickup"],
  ["prac_hwp_3", "prac_hw_roofings", "Iron Sheets Gauge 30", 38000, 42000, "Building materials", "hw_cat_sb_building", img("hw-ironsheets"), 8, "oversize", "truck"],
  ["prac_hwp_4", "prac_hw_roofings", "Y12 Rebar 12 m", 42000, null, "Building materials", "hw_cat_sb_building", img("hw-rebar"), 11, "oversize", "truck"],
  ["prac_hwp_5", "prac_hw_kampala_mart", "Steel Wheelbarrow", 185000, 205000, "Tools", "hw_cat_sb_tools", img("hw-wheelbarrow"), 18, "bulky", "pickup"],
  ["prac_hwp_6", "prac_hw_kalerwe", "Panga and Jembe Set", 28000, 32000, "Garden", "hw_cat_sb_garden", img("hw-panga"), 3.5, "medium", "boda"],
  ["prac_hwp_7", "prac_hw_ntinda", "Emulsion Paint 20 L", 145000, 160000, "Paint", "hw_cat_sb_paint", "/practice-buy/products/pe_hw_2.webp", 24, "medium", "car"],
  ["prac_hwp_8", "prac_hw_kalerwe", "Extension Socket (4-way)", 25000, null, "Electrical", "hw_cat_sb_electrical", "/practice-buy/products/pe_hw_5.webp", 0.8, "small", "boda"],
  ["prac_hwp_9", "prac_hw_ntinda", "Heavy Duty Padlock", 18000, 22000, "Tools", "hw_cat_sb_tools", "/practice-buy/products/pe_hw_4.webp", 0.5, "small", "boda"],
];
const HW_PRODUCTS = HW_ROWS.map(([id, store_id, title, price, compare_at_price, category_name, vertical_category_id, image_url, weight_kg, size_class, requires_vehicle]) => ({
  id, store_id, title, slug: id, price, compare_at_price, category_name, vertical_category_id, image_url, weight_kg, size_class, requires_vehicle,
  badge: compare_at_price ? "Deal" : null, inventory_quantity: 100, status: "active", has_variants: 0, variants: [],
  description: `${title}. Practice hardware item.`,
}));
const HW_CATEGORIES = [
  { id: "hw_cat_sb_building", slug: "building-materials", label: "Building materials", imageUrl: img("hw-building") },
  { id: "hw_cat_sb_tools", slug: "tools", label: "Tools", imageUrl: img("hw-tools") },
  { id: "hw_cat_sb_garden", slug: "garden", label: "Garden", imageUrl: img("hw-garden") },
  { id: "hw_cat_sb_plumbing", slug: "plumbing", label: "Plumbing", imageUrl: "/practice-buy/hardware/plumbing.svg" },
  { id: "hw_cat_sb_electrical", slug: "electrical", label: "Electrical", imageUrl: "/practice-buy/products/pe_hw_5.webp" },
  { id: "hw_cat_sb_paint", slug: "paint", label: "Paint", imageUrl: "/practice-buy/products/pe_hw_2.webp" },
  { id: "hw_cat_sb_cement", slug: "cement-aggregates", label: "Cement & aggregates", imageUrl: "/practice-buy/products/pe_hw_1.webp" },
];
const hwDecorated = () => HW_PRODUCTS.map((p) => ({ ...p, storeName: storeName(p.store_id), store_name: storeName(p.store_id), storeSlug: HW_STORES.find((s) => s.id === p.store_id)?.slug, verticalCategoryId: p.vertical_category_id, weightKg: p.weight_kg, sizeClass: p.size_class, requiresVehicle: p.requires_vehicle }));
const hwStoreRow = (s: (typeof HW_STORES)[number], lat: number, lng: number) => ({
  id: s.id, name: s.name, slug: s.slug, category: "stores", vertical: "hardware", sub_category: "Hardware", address: s.address, lat: s.lat, lng: s.lng,
  logo_url: s.image, banner_url: s.image, is_open: 1, delivery_enabled: 1, pickup_enabled: 1, min_order_amount: 15000, status: "active",
  distanceKm: Math.round(haversineKm(lat, lng, s.lat, s.lng) * 10) / 10, withinCoverage: true, openNow: true, minOrderAmount: 15000,
  deliveryVehicleTypes: s.vehicles, deliveryTypeLabels: s.vehicles.map((v) => VEHICLE_LABEL[v] ?? v), bulkyHandling: s.bulky, subcategories: s.cats,
});

export function createBuySimulation() {
  return (url: URL, method: string): Response | null => {
    if (method !== "GET") return null;
    const path = url.pathname;
    const lat = Number(url.searchParams.get("lat") || PRACTICE_ENTEBBE.lat);
    const lng = Number(url.searchParams.get("lng") || PRACTICE_ENTEBBE.lng);
    if (path === "/v1/hardware/home") {
      const byId = (id: string) => hwDecorated().find((p) => p.id === id)!;
      return json({
        enabled: true,
        cards: [
          { key: "building", slug: "building-materials", enabled: true, label: "Building", imageUrl: img("hw-building") },
          { key: "tools", slug: "tools", enabled: true, label: "Tools", imageUrl: img("hw-tools") },
          { key: "garden", slug: "garden", enabled: true, label: "Garden", imageUrl: img("hw-garden") },
        ],
        categories: HW_CATEGORIES,
        hero: { configuredSource: "featured", source: "featured", title: "Featured", fellBackToFeatured: false, items: ["prac_hwp_3", "prac_hwp_1", "prac_hwp_5", "prac_hwp_6", "prac_hwp_7"].map(byId) },
        deals: hwDecorated().filter((p) => p.compare_at_price && p.compare_at_price > p.price),
        stores: HW_STORES.map((s) => hwStoreRow(s, lat, lng)).sort((a, b) => a.distanceKm - b.distanceKm),
      });
    }
    if (path === "/v1/hardware/search") {
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const cat = (url.searchParams.get("category") ?? "").trim().toLowerCase();
      const catRow = HW_CATEGORIES.find((c) => c.id === cat || c.slug === cat);
      const items = hwDecorated().filter((p) => (!q || `${p.title} ${p.category_name} ${p.store_name}`.toLowerCase().includes(q)) && (!cat || p.vertical_category_id === catRow?.id || p.category_name.toLowerCase() === cat));
      return json({ items, total: items.length, query: q, category: cat || null, sort: url.searchParams.get("sort") ?? "relevance" });
    }
    if (path === "/v1/hardware/directory") {
      const stores = HW_STORES.map((s) => hwStoreRow(s, lat, lng));
      return json({ enabled: true, radiusKm: 25, located: true, total: stores.length, stores });
    }
    // Practice store and product pages for the mirrored hardware seed.
    const storeMatch = path.match(/^\/v1\/marketplace\/stores\/(prac_hw_[a-z_]+)(\/products)?$/);
    if (storeMatch) {
      const st = HW_STORES.find((s) => s.id === storeMatch[1]);
      if (!st) return null;
      if (storeMatch[2]) return json({ products: HW_PRODUCTS.filter((p) => p.store_id === st.id) });
      return json({ store: hwStoreRow(st, lat, lng) });
    }
    const productMatch = path.match(/^\/v1\/marketplace\/products\/(prac_hwp_\d+)$/);
    if (productMatch) {
      const p = HW_PRODUCTS.find((x) => x.id === productMatch[1]);
      const st = p ? HW_STORES.find((s) => s.id === p.store_id) : undefined;
      if (!p || !st) return null;
      return json({ product: { ...p, store_name: st.name, store_slug: st.slug }, store: hwStoreRow(st, lat, lng) });
    }
    if (path === "/v1/buy/bestsellers") {
      const groups = [
        { type: "groceries", items: pick([["pe_central_market", "pe_cm_1"], ["pe_lakeside_mart", "pe_lm_2"], ["pe_lake_fish", "pe_lf_1"], ["pe_sunrise_bakers", "pe_sb_2"]]) },
        { type: "shops", items: pick([["pe_shoreline_fashion", "pe_sf_1"], ["pe_phones_hub", "pe_ph_3"], ["pe_shoreline_fashion", "pe_sf_3"], ["pe_phones_hub", "pe_ph_5"]]) },
        { type: "hardware", items: pick([["prac_hw_roofings", "prac_hwp_3"], ["prac_hw_kampala_mart", "prac_hwp_1"], ["prac_hw_kampala_mart", "prac_hwp_5"], ["prac_hw_kalerwe", "prac_hwp_6"]]) },
      ];
      return json({ windowDays: 30, typeOrder: ["groceries", "shops", "hardware"], groups });
    }
    return null;
  };
}

/** Demo-only rules; live data has none yet (see the PR's backend gaps). */
const PRACTICE_NOT_SUITABLE: Record<string, string[]> = {
  pe_vp_1: ["pregnant"],            // Ibuprofen 400 mg
  pe_lp_3: ["child"],               // Vitamin C 1000 mg (adult strength)
  pe_vp_2: ["child"],               // Cough syrup (adult)
};

/** Adds the demo `not_suitable_for` lists to marketplace product payloads in practice. */
export async function decoratePracticeBuyResponse(url: URL, response: Response): Promise<Response> {
  if (!url.pathname.startsWith("/v1/marketplace/") || !response.ok) return response;
  const type = response.headers.get("Content-Type") ?? "";
  if (!type.includes("json")) return response;
  const data = await response.clone().json().catch(() => null);
  if (!data || typeof data !== "object") return response;
  let touched = false;
  const visit = (node: unknown) => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!node || typeof node !== "object") return;
    const row = node as Record<string, unknown>;
    const rule = typeof row.id === "string" ? PRACTICE_NOT_SUITABLE[row.id] : undefined;
    if (rule && typeof row.title === "string") { row.not_suitable_for = rule; touched = true; }
    for (const value of Object.values(row)) if (value && typeof value === "object") visit(value);
  };
  visit(data);
  return touched ? json(data, response.status) : response;
}
