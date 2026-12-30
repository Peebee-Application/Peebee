"use client";

import { Flame } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { DEFAULT_PRODUCT_VARIATIONS, resolveProductVariations, type ProductOption, type ProductVariationSettings } from "@peebee/shared";
import { StreamPullCard, useSpotlightPull } from "../../components/buy/BuyHome";
import { BuyFilterSheet, activeFilterCount, radiusKmFromFilter, type BuyFilterValue } from "../../components/buy/BuyFilterSheet";
import { BuyProductCard } from "../../components/buy/BuyProductCard";
import { BuySearchBar } from "../../components/buy/BuySearchBar";
import { BuyCategoryCards, BuyHeroRow, BuyNearList, BuySection, BuyThreeCards, BuyTitleRow, BuyTrust, useMultiCartGuard } from "../../components/buy/BuyVertical";
import { PushLink } from "../../components/buy/motion";
import { api } from "../../lib/api";
import { fetchBuyBestsellers, type BuyBestseller } from "../../lib/buy-redesign";
import { fetchGroceriesDirectory, fetchGroceriesHome, type DirectoryEntity, type GrocerySettingsSummary } from "../../lib/groceries-api";
import { haversineKm, useCustomerLocation } from "../../lib/location";
import { productPricing, type MarketVariant } from "../../lib/product-pricing";

type GStore = { id: string; name: string; slug?: string; category?: string; banner_url?: string | null; logo_url?: string | null; lat?: number | null; lng?: number | null; distance_km?: number | null; is_open?: number | boolean };
type GProduct = {
  id: string; store_id: string; store_name?: string; title: string; price: number; compare_at_price?: number | null; image_url?: string | null;
  category_name?: string | null; variants?: MarketVariant[] | null; options?: ProductOption[] | null; inventory_quantity?: number | null; badge?: string | null;
};

const THREE = [
  { key: "supermarkets", label: "Supermarkets", image: "/practice-buy/redesign/g-supermarket.webp", href: "/groceries/supermarkets", flag: "supermarketsEnabled" },
  { key: "shops", label: "Retail Shops", image: "/practice-buy/redesign/g-shop.webp", href: "/groceries/shops", flag: "shopsEnabled" },
  { key: "markets", label: "Markets", image: "/practice-buy/redesign/g-market.webp", href: "/groceries/markets", flag: "marketEnabled" },
] as const;

export default function GroceriesDepartmentPage() {
  return <Suspense fallback={null}><GroceriesHome /></Suspense>;
}

function GroceriesHome() {
  const router = useRouter();
  const params = useSearchParams();
  const category = params.get("cat") ?? "";
  const { lat, lng } = useCustomerLocation();
  const { rootRef, statusRef } = useSpotlightPull(false, "/spotlight?category=groceries");
  const [settings, setSettings] = useState<GrocerySettingsSummary | null>(null);
  const [stores, setStores] = useState<GStore[]>([]);
  const [products, setProducts] = useState<GProduct[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [hero, setHero] = useState<BuyBestseller[]>([]);
  const [markets, setMarkets] = useState<DirectoryEntity[]>([]);
  const [variation, setVariation] = useState<ProductVariationSettings>(DEFAULT_PRODUCT_VARIATIONS);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<BuyFilterValue>({});
  const [filterOpen, setFilterOpen] = useState(false);
  const guard = useMultiCartGuard();

  useEffect(() => {
    let live = true;
    (async () => {
      const [home, list, best, mk, conf] = await Promise.all([
        fetchGroceriesHome().catch(() => null),
        api.getMarketplaceStores("groceries", lat, lng).catch(() => ({ stores: [] as GStore[] })),
        fetchBuyBestsellers(6).catch(() => []),
        fetchGroceriesDirectory("markets", { lat, lng, limit: 6 }).catch(() => null),
        api.getSettings().catch(() => null),
      ]);
      if (!live) return;
      setSettings(home?.settings ?? null);
      const all = ((list.stores ?? []) as GStore[]).map((s) => ({
        ...s,
        distance_km: s.distance_km ?? (lat != null && lng != null && s.lat != null && s.lng != null ? Math.round(haversineKm(lat, lng, Number(s.lat), Number(s.lng)) * 10) / 10 : null),
      })).sort((a, b) => (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9));
      setStores(all);
      setHero(best.find((g) => g.type === "groceries")?.items ?? []);
      setMarkets(mk?.items ?? []);
      if (conf?.settings?.productVariations) setVariation(resolveProductVariations(conf.settings.productVariations));
      const lists = await Promise.all(all.slice(0, 10).map((st) => api.getMarketplaceStoreProducts(st.id)
        .then((r) => (r.products ?? []).map((p: GProduct) => ({ ...p, store_id: st.id, store_name: st.name, price: Number(p.price) || 0 })))
        .catch(() => [] as GProduct[])));
      if (!live) return;
      setProducts(lists.flat());
      setLoaded(true);
    })();
    return () => { live = false; };
  }, [lat, lng]);

  const cats = useMemo(() => {
    const map = new Map<string, { count: number; image: string | null }>();
    for (const p of products) {
      const name = p.category_name?.trim();
      if (!name) continue;
      const row = map.get(name) ?? { count: 0, image: null };
      row.count += 1;
      if (!row.image && p.image_url) row.image = p.image_url;
      map.set(name, row);
    }
    return [...map.entries()].sort((a, b) => b[1].count - a[1].count).map(([label, v]) => ({ key: label, label, count: v.count, image: v.image, href: `/groceries?cat=${encodeURIComponent(label)}` }));
  }, [products]);
  const tabs = useMemo(() => [{ id: "", label: "All" }, ...cats.map((c) => ({ id: c.key, label: c.label }))], [cats]);

  const radius = radiusKmFromFilter(filters);
  const near = new Map(stores.map((s) => [s.id, s.distance_km ?? null]));
  const q = query.trim().toLowerCase();
  const matches = products.filter((p) => (!category || p.category_name === category) && (!q || `${p.title} ${p.category_name ?? ""} ${p.store_name ?? ""}`.toLowerCase().includes(q)) && (radius == null || (near.get(p.store_id) ?? 0) <= radius));
  if (filters.sort?.[0] === "Lowest price") matches.sort((a, b) => productPricing(a).price - productPricing(b).price);
  const listing = category !== "" || q !== "" || activeFilterCount(filters) > 0;
  const deals = products.filter((p) => productPricing(p).discount > 0).slice(0, 8);

  const card = (p: GProduct | BuyBestseller, size: "compact" | "featured" = "compact", tag?: string | null) => {
    const storeId = p.store_id ?? "";
    return (
      <div key={p.id} role="listitem" className={size === "featured" ? "buyx-rowcard buyx-rowcard--big" : "buyx-rowcard"}>
        <BuyProductCard
          product={{ ...p, store_name: p.store_name ?? null }}
          size={size}
          tag={tag}
          settings={variation}
          fallbackCategory="groceries"
          onAdd={(v) => guard.add({ productId: p.id, storeId, storeName: p.store_name ?? undefined, title: p.title, variantId: v?.id, variantTitle: v?.title, price: v ? Number(v.price) : Number(p.price), compareAtPrice: (v ? v.compare_at_price : p.compare_at_price) ?? undefined, imageUrl: (v?.image_url || p.image_url) ?? undefined, category: "groceries" })}
        />
      </div>
    );
  };
  const three = THREE.filter((c) => !settings || settings[c.flag] !== false).map(({ key, label, image, href }) => ({ key, label, image, href }));
  const supermarkets = stores.slice(0, 3);

  return (
    <div ref={rootRef} className="buyx-page customer-nav-content-clearance mx-auto max-w-lg" data-testid="groceries-hub">
      <p ref={statusRef} className="sr-only" role="status" />
      <StreamPullCard liveCount={0} label="Grocery Stream" />
      <BuyTitleRow title={category || "Groceries"} id="groceries-title" />
      {!category && <BuyThreeCards cards={three} />}
      <BuySearchBar tabs={tabs} activeId={category} onSelect={(id) => router.replace(id ? `/groceries?cat=${encodeURIComponent(id)}` : "/groceries", { scroll: false })} query={query} onQueryChange={setQuery} ariaLabel="Grocery categories" onFilterClick={() => setFilterOpen(true)} filterCount={activeFilterCount(filters)} />

      {listing ? (
        <BuySection title={!loaded ? "Loading…" : `${matches.length} item${matches.length === 1 ? "" : "s"}`} label="Grocery products">
          {loaded && matches.length === 0 ? <p className="buyx-empty">Nothing here from nearby shops right now.</p> : <div className="buyx-grid" role="list">{matches.map((p) => card(p))}</div>}
        </BuySection>
      ) : (
        <>
          {hero.length > 0 && (
            <BuyHeroRow title="Bestsellers" icon={Flame}>
              {hero.map((p, i) => card(p, "featured", `#${i + 1}`))}
            </BuyHeroRow>
          )}
          {cats.length > 0 && (
            <BuySection title="Categories">
              <BuyCategoryCards items={cats.slice(0, 8)} />
            </BuySection>
          )}
          {!loaded && <div className="buyx-skel" style={{ marginTop: 20 }} aria-hidden="true"><i /><i /></div>}
          {deals.length > 0 && (
            <BuySection title="Deals today">
              <div className="buyx-row" role="list">{deals.map((p) => card(p))}</div>
            </BuySection>
          )}
          {markets.length > 0 && (
            <BuySection title="Markets near you" href="/groceries/markets">
              <div className="buyx-row" role="list">
                {markets.map((m) => (
                  <PushLink key={m.id} href={`/groceries/markets/${encodeURIComponent(m.slug || m.id)}`} className="buyx-mk" role="listitem">
                    <img src={m.imageUrl || "/practice-buy/redesign/g-market2.webp"} alt="" loading="lazy" />
                    <span className="buyx-mk__bd block">
                      <b className="buyx-mk__n block">{m.name}</b>
                      <span className="buyx-mk__s block"><span className={m.openStatus === "closed" ? "buyx-closed" : "buyx-open"}>{m.openStatus === "closed" ? "Closed" : "Open"}</span>{m.distanceKm != null ? ` · ${m.distanceKm} km` : ""} · Rider shops for you</span>
                    </span>
                  </PushLink>
                ))}
              </div>
            </BuySection>
          )}
          {supermarkets.length > 0 && (
            <BuySection title="Shops near you" href="/groceries/supermarkets">
              <BuyNearList stores={supermarkets.map((s) => ({ id: s.id, name: s.name, image: s.banner_url ?? s.logo_url ?? null, open: s.is_open === undefined ? true : Boolean(Number(s.is_open)), distanceKm: s.distance_km, line: "Delivery · Pickup" }))} />
            </BuySection>
          )}
        </>
      )}
      <BuyTrust />
      <BuyFilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} value={filters} onChange={setFilters} resultCount={listing ? matches.length : undefined} />
      {guard.sheet}
    </div>
  );
}
