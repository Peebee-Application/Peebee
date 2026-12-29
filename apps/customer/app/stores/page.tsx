"use client";

import { MarketFeaturedProducts } from "../../components/marketplace/MarketFeaturedProducts";
import {
  Building2,
  MapPin,
  RefreshCw,
  ShoppingBag,
  ShoppingBasket,
  Store,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { retailDirectoryStatus } from "../../lib/retail-directory";
import { LiveStreamChannel, LiveStreamViewer, PinnedProduct } from "../../components/LiveStreamViewer";
import { CartDrawer } from "../../components/CartDrawer";
import { ShoppingExtras } from "../../components/shopping/ShoppingExtras";
import { useCustomerLocation, formatDistanceKm, haversineKm } from "../../lib/location";
import { addToCart as addMarketplaceCartItem } from "../../lib/cart";
import { FilterSearchBar } from "../../components/FilterSearchBar";
import { useStickyExpand } from "../../components/buy/motion";
import {
  MarketProductCard,
  type MarketVariant,
  defaultVariant,
  PromoBanner,
} from "../../components/marketplace/MarketplaceUI";
import { CollectionHero, LiveRail, useCollectionTitleFocus } from "../../components/shopping/collection";

type DepartmentKey = "all" | "fashion" | "beauty" | "electronics" | "home_kitchen";

interface MarketplaceStore {
  id: string;
  name: string;
  slug: string;
  category: "groceries" | "stores";
  sub_category?: string;
  department?: string;
  mall_id?: string | null;
  mall_name?: string | null;
  description: string | null;
  announcement?: string | null;
  logo_url: string | null;
  banner_url: string | null;
  phone: string | null;
  whatsapp_number?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  distance_km?: number | null;
  is_open?: number | boolean;
  open_now?: boolean;
  delivery_enabled?: number | boolean;
  pickup_enabled?: number | boolean;
  min_order_amount?: number | null;
  inventory_mode?: string | null;
  is_live?: number | boolean;
  live_channel_title?: string | null;
  live_stream_url?: string | null;
  live_viewer_count?: number;
}

interface VerifiedMall {
  id: string;
  slug: string;
  name: string;
  area: string | null;
  city: string;
  address: string | null;
  storeCount: number;
}

interface ProductItem {
  id: string;
  store_id: string;
  store_name?: string;
  store_department?: DepartmentKey;
  title: string;
  description: string | null;
  price: number;
  compare_at_price: number | null;
  badge?: string | null;
  image_url: string | null;
  category_name?: string | null;
  variants?: MarketVariant[] | null;
}

const RETAIL_DEPARTMENTS: Array<{ id: DepartmentKey; label: string; summary: string }> = [
  { id: "all", label: "All Stores", summary: "Every participating retail merchant near you" },
  { id: "fashion", label: "Fashion & Boutiques", summary: "Clothing, footwear, and accessories" },
  { id: "beauty", label: "Beauty & Cosmetics", summary: "Skincare, cosmetics, hair, and personal care" },
  { id: "electronics", label: "Electronics", summary: "Phones, audio, accessories, and gadgets" },
  { id: "home_kitchen", label: "Home & Kitchen", summary: "Cookware, decor, bedding, and home essentials" },
];

const DEPARTMENT_LABEL: Record<string, string> = {
  fashion: "Fashion & Boutiques",
  beauty: "Beauty & Cosmetics",
  electronics: "Electronics",
  home_kitchen: "Home & Kitchen",
  general: "Retail Store",
};

const PAGE_SIZE = 24;
const ugx = (val: number) => `UGX ${Math.round(Number(val)).toLocaleString("en-UG")}`;
const truthy = (v: unknown) => v === true || v === 1 || v === "1";

function normalizeDepartment(store: Pick<MarketplaceStore, "department" | "sub_category">): DepartmentKey | "general" {
  const raw = String(store.department ?? store.sub_category ?? "").trim().toLowerCase();
  if (raw === "fashion" || /(fashion|boutique|cloth|apparel|footwear|shoe|sneaker|accessor)/.test(raw)) return "fashion";
  if (raw === "beauty" || /(beauty|cosmetic|skincare|hair|makeup)/.test(raw)) return "beauty";
  if (raw === "electronics" || /(electronic|gadget|phone|tech|audio|computer|appliance)/.test(raw)) return "electronics";
  if (raw === "home_kitchen" || /(home|kitchen|furniture|decor|living|household|cookware|bedding)/.test(raw)) return "home_kitchen";
  return "general";
}

function formatEffectiveMinimum(minOrderAmount: number | null | undefined): string {
  if (minOrderAmount == null) return "No minimum";
  const amount = Number(minOrderAmount);
  if (!Number.isFinite(amount) || amount <= 0) return "No minimum";
  return `Min ${ugx(amount)} (before discounts)`;
}

export default function StoresPage() {
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [stores, setStores] = useState<MarketplaceStore[]>([]);
  const [totalStores, setTotalStores] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [isDemoCatalog, setIsDemoCatalog] = useState(false);
  const [malls, setMalls] = useState<VerifiedMall[]>([]);
  const [selectedMallId, setSelectedMallId] = useState<string | null>(null);
  const [liveChannels, setLiveChannels] = useState<LiveStreamChannel[]>([]);
  const [featuredProducts, setFeaturedProducts] = useState<ProductItem[]>([]);
  const [selectedDepartment, setSelectedDepartment] = useState<DepartmentKey>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [error, setError] = useState("");
  const [moreError, setMoreError] = useState("");
  const directoryRequest = useRef(0);

  // Live Stream modal state
  const [activeLiveChannel, setActiveLiveChannel] = useState<LiveStreamChannel | null>(null);
  const [pinnedProduct, setPinnedProduct] = useState<PinnedProduct | null>(null);

  // Cart state
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);

  const { lat: userLat, lng: userLng } = useCustomerLocation();

  const enrichStores = useCallback(
    (rows: MarketplaceStore[]): MarketplaceStore[] =>
      rows.map((s) => {
        let dist = s.distance_km ?? null;
        if (dist == null && userLat != null && userLng != null && s.lat != null && s.lng != null) {
          dist = Math.round(haversineKm(userLat, userLng, Number(s.lat), Number(s.lng)) * 10) / 10;
        }
        return {
          ...s,
          department: normalizeDepartment(s),
          distance_km: dist,
        };
      }),
    [userLat, userLng],
  );

  const loadData = useCallback(async () => {
    const request = ++directoryRequest.current;
    setLoading(true);
    setLoadingMore(false);
    setMoreError("");
    setError("");
    try {
      const [storesRes, liveRes, mallsRes] = await Promise.all([
        api.getMarketplaceStores("stores", userLat, userLng, {
          department: selectedDepartment,
          mallId: selectedMallId ?? undefined,
          limit: PAGE_SIZE,
          offset: 0,
        }),
        api.getMarketplaceLiveChannels().catch(() => ({ liveChannels: [] })),
        api.getMarketplaceMalls().catch(() => ({ malls: [], groupingOnly: true })),
      ]);

      if (request !== directoryRequest.current) return;
      const retailStores = enrichStores((storesRes.stores || []) as MarketplaceStore[]);
      setStores(retailStores);
      setTotalStores(storesRes.total ?? retailStores.length);
      setHasMore(Boolean(storesRes.hasMore));
      setNextOffset(storesRes.nextOffset ?? null);
      setIsDemoCatalog(Boolean(storesRes.demoCatalog));
      setMalls(mallsRes.malls || []);

      const live: LiveStreamChannel[] = (liveRes.liveChannels || [])
        .filter((c: any) => c.category === "stores" || !c.category)
        .map((c: any) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          logo_url: c.logo_url,
          banner_url: c.banner_url,
          category: c.category || "stores",
          live_channel_title: c.live_channel_title,
          live_stream_url: c.live_stream_url,
          live_viewer_count: Number(c.live_viewer_count) || 0,
        }));
      setLiveChannels(live);

      // Optional secondary discovery shelf: sample items from visible nearby stores (never replaces the full store directory)
      if (retailStores.length > 0) {
        const subset = retailStores.slice(0, 8);
        const results = await Promise.all(
          subset.map(async (st) => {
            try {
              const prodRes = await api.getMarketplaceStoreProducts(st.id).catch(() => ({ products: [] }));
              const dept = normalizeDepartment(st);
              return (prodRes.products || []).slice(0, 6).map((p: any) => ({
                id: p.id,
                store_id: st.id,
                store_name: st.name,
                store_department: dept === "general" ? undefined : dept,
                title: p.title,
                description: p.description,
                price: Number(p.price) || 0,
                compare_at_price: p.compare_at_price ? Number(p.compare_at_price) : null,
                badge: p.badge,
                image_url: p.image_url,
                category_name: p.category_name,
                variants: Array.isArray(p.variants)
                  ? p.variants.map((v: any) => ({
                      id: String(v.id),
                      title: String(v.title),
                      price: Number(v.price) || 0,
                      compare_at_price: v.compare_at_price ? Number(v.compare_at_price) : null,
                    }))
                  : null,
              }));
            } catch {
              return [];
            }
          }),
        );
        if (request === directoryRequest.current) setFeaturedProducts(results.flat());
      } else {
        setFeaturedProducts([]);
      }
    } catch (err) {
      if (request !== directoryRequest.current) return;
      setError(errorMessage(err));
      setStores([]);
      setFeaturedProducts([]);
      setTotalStores(0);
      setHasMore(false);
      setNextOffset(null);
    } finally {
      if (request === directoryRequest.current) setLoading(false);
    }
  }, [userLat, userLng, selectedDepartment, selectedMallId, enrichStores]);

  useEffect(() => {
    void loadData();
    return () => { directoryRequest.current++; };
  }, [loadData]);

  async function handleLoadMore() {
    if (loading || loadingMore || !hasMore || nextOffset == null) return;
    const request = directoryRequest.current;
    setLoadingMore(true);
    setMoreError("");
    try {
      const moreRes = await api.getMarketplaceStores("stores", userLat, userLng, {
        department: selectedDepartment,
        mallId: selectedMallId ?? undefined,
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      if (request !== directoryRequest.current) return;
      const moreStores = enrichStores((moreRes.stores || []) as MarketplaceStore[]);
      setStores((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        return [...prev, ...moreStores.filter((s) => !seen.has(s.id))];
      });
      setTotalStores(moreRes.total ?? totalStores);
      setHasMore(Boolean(moreRes.hasMore));
      setNextOffset(moreRes.nextOffset ?? null);
    } catch (err) {
      if (request === directoryRequest.current) setMoreError(errorMessage(err));
    } finally {
      if (request === directoryRequest.current) setLoadingMore(false);
    }
  }

  function handleOpenLive(channel: LiveStreamChannel) {
    setActiveLiveChannel(channel);
    // Never borrow another store's product as a pinned live-selling item.
    const ownPinned = featuredProducts.find((p) => p.store_id === channel.id) ?? null;
    if (ownPinned) {
      setPinnedProduct({
        id: ownPinned.id,
        title: ownPinned.title,
        price: ownPinned.price,
        compare_at_price: ownPinned.compare_at_price || undefined,
        image_url: ownPinned.image_url || undefined,
        badge: ownPinned.badge || undefined,
      });
    } else {
      setPinnedProduct(null);
    }
  }

  function handleAddToCart(
    item: {
      id: string;
      title: string;
      price: number;
      store_id?: string;
      store_name?: string;
      compare_at_price?: number | null;
      image_url?: string | null;
      category_name?: string | null;
      variants?: MarketVariant[] | null;
    },
    chosen?: MarketVariant,
  ) {
    const v = chosen ?? defaultVariant(item);
    addMarketplaceCartItem({
      productId: item.id,
      storeId: item.store_id || "store_default",
      storeName: item.store_name || "Partner Store",
      title: item.title,
      variantId: v?.id,
      variantTitle: v?.title,
      price: v?.price ?? item.price,
      compareAtPrice: (v ? v.compare_at_price : item.compare_at_price) || undefined,
      imageUrl: v?.image_url || item.image_url || undefined,
      category: item.category_name || undefined,
      quantity: 1,
    });
  }

  const q = searchQuery.trim().toLowerCase();
  const filteredStores = useMemo(
    () =>
      stores.filter((s) => {
        if (!q) return true;
        return `${s.name} ${s.description || ""} ${s.address || ""} ${s.mall_name || ""} ${s.sub_category || ""} ${DEPARTMENT_LABEL[s.department || "general"] ?? ""}`
          .toLowerCase()
          .includes(q);
      }),
    [stores, q],
  );

  const directoryStatus = retailDirectoryStatus({ query: q, matched: filteredStores.length, loaded: stores.length, total: totalStores, hasMore: hasMore && nextOffset != null, demo: isDemoCatalog });

  const filteredProducts = useMemo(
    () =>
      featuredProducts.filter((p) => {
        if (!q) return true;
        return `${p.title} ${p.description || ""} ${p.store_name || ""}`.toLowerCase().includes(q);
      }),
    [featuredProducts, q],
  );

  const filterBarRef = useRef<HTMLDivElement>(null);
  useStickyExpand(filterBarRef, 70);
  useCollectionTitleFocus("stores-title");

  const heroSlides = [
    ...liveChannels.slice(0, 2).map((c) => ({
      id: `live-${c.id}`,
      title: c.live_channel_title || `Live from ${c.name}`,
      subtitle: c.name,
      imageUrl: c.banner_url || c.logo_url,
      cta: "Watch",
      onCta: () => handleOpenLive(c),
    })),
    ...filteredStores.filter((s) => s.banner_url || s.logo_url).slice(0, 4).map((s) => ({
      id: s.id,
      title: s.name,
      subtitle: s.mall_name ? `${s.mall_name} · Independent merchant` : DEPARTMENT_LABEL[s.department || "general"],
      imageUrl: s.banner_url || s.logo_url,
      href: `/store/${s.id}`,
    })),
  ];

  const activeDeptMeta = RETAIL_DEPARTMENTS.find((d) => d.id === selectedDepartment) ?? RETAIL_DEPARTMENTS[0]!;

  return (
    <div className="shop-page mx-auto max-w-xl space-y-5 px-4 pb-28 pt-5">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 id="stores-title" tabIndex={-1} className="page-title outline-none">Retail Stores</h1>
          <p className="mt-0.5 text-xs text-ink-500">{activeDeptMeta.summary}</p>
        </div>
        <Link
          href="/shoplist"
          className="flex shrink-0 items-center gap-1.5 rounded-full bg-[rgb(var(--surface-muted))] px-3.5 py-2 text-xs font-semibold text-ink transition hover:text-gold"
        >
          <span>Saved</span>
          <ShoppingBag className="h-3.5 w-3.5 text-gold" />
        </Link>
      </div>
      <ShoppingExtras />

      {/* Department-first navigation bar */}
      <div ref={filterBarRef} className="buy-collection__bar" data-sticky-top-bar="">
        <FilterSearchBar
          tabs={RETAIL_DEPARTMENTS.map((d) => ({ id: d.id, label: d.label }))}
          activeId={selectedDepartment}
          onSelect={(id) => setSelectedDepartment(id as DepartmentKey)}
          query={searchQuery}
          onQueryChange={setSearchQuery}
          placeholder="Search stores, malls, departments…"
          ariaLabel="Retail departments"
          searchAriaLabel="Search retail stores"
        />
      </div>

      {/* Optional verified physical mall grouping filter (grouping only — tenants are independent merchants) */}
      {malls.length > 0 && (
        <section className="space-y-2" aria-label="Verified malls">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-ink">
              <Building2 className="h-3.5 w-3.5 text-gold" aria-hidden />
              Verified malls &amp; plazas
            </span>
            <span className="text-[11px] text-ink-500">Location grouping · independent merchants</span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedMallId(null)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                selectedMallId === null
                  ? "border-gold bg-gold/15 text-ink"
                  : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500"
              }`}
            >
              All locations
            </button>
            {malls.map((mall) => (
              <button
                key={mall.id}
                type="button"
                onClick={() => setSelectedMallId(selectedMallId === mall.id ? null : mall.id)}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  selectedMallId === mall.id
                    ? "border-gold bg-gold/15 text-ink"
                    : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500"
                }`}
              >
                {mall.name} ({mall.storeCount})
              </button>
            ))}
          </div>
        </section>
      )}

      {isDemoCatalog && (
        <div className="rounded-[20px] border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800">
          Sandbox preview catalogue shown — switch to live verified stores once merchants are active in this area.
        </div>
      )}

      <PromoBanner
        eyebrow={isDemoCatalog ? "Preview catalogue" : "Verified local merchants"}
        title="Browse participating stores by department"
        body="See the delivery fee for your address before you order. Per-store minimums apply to each store's catalogue subtotal before discounts."
        icon={<ShoppingBasket className="h-8 w-8" aria-hidden />}
      />

      <CollectionHero slides={heroSlides} label="Featured stores" />
      <LiveRail shops={liveChannels} onOpen={handleOpenLive} />

      {/* PRIMARY: Department-First Participating Stores Directory */}
      <section className="space-y-3" aria-label="Participating retail stores">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold tracking-tight text-ink">
            {selectedDepartment === "all" ? "Nearby Participating Stores" : `${activeDeptMeta.label} Directory`}
          </h2>
          <span className="text-xs font-medium text-ink-500">
            {directoryStatus.count}
          </span>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-24 animate-pulse rounded-[24px] bg-[rgb(var(--surface-muted))]"
              />
            ))}
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded-[24px] border border-red-500/25 bg-red-500/10 p-6 text-center space-y-3"
          >
            <p className="text-sm font-semibold text-red-700">{error}</p>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 rounded-full bg-gold px-5 py-2 text-xs font-bold text-ink-gold"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              Retry
            </button>
          </div>
        ) : filteredStores.length === 0 ? (
          <div className="rounded-[24px] bg-[rgb(var(--surface-muted))] p-8 text-center text-sm text-ink-500 space-y-2">
            <Store className="mx-auto h-7 w-7 text-ink-500/60" aria-hidden />
            <p className="font-semibold text-ink">{directoryStatus.emptyTitle}</p>
            <p className="text-xs">{directoryStatus.emptyHelp}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredStores.map((s) => {
              const open = s.open_now != null ? s.open_now : truthy(s.is_open ?? 1);
              const fulfilment = [
                truthy(s.delivery_enabled ?? 1) ? "Delivery" : null,
                truthy(s.pickup_enabled) ? "Pickup" : null,
              ].filter(Boolean).join(" · ") || "Check store";
              const deptLabel = DEPARTMENT_LABEL[s.department || "general"] ?? "Retail Store";
              return (
                <Link
                  key={s.id}
                  href={`/store/${s.id}`}
                  className="flex items-center gap-3.5 rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 shadow-[var(--shadow-card)] transition hover:shadow-[var(--shadow-card-hover)] active:scale-[0.98]"
                >
                  <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-[18px] bg-[rgb(var(--surface-muted))]">
                    {s.logo_url ? (
                      <img
                        src={s.logo_url}
                        alt={s.name}
                        className="h-full w-full object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                          const fb = e.currentTarget.nextElementSibling as HTMLElement | null;
                          if (fb) fb.style.display = "flex";
                        }}
                      />
                    ) : null}
                    <div
                      style={{ display: s.logo_url ? "none" : "flex" }}
                      className="h-full w-full items-center justify-center bg-gold/20 font-bold text-gold text-lg"
                    >
                      {s.name.slice(0, 2).toUpperCase()}
                    </div>
                    {s.is_live ? (
                      <span className="absolute bottom-1 inset-x-1 rounded-full bg-red-600 text-center text-[7px] font-black uppercase text-white animate-pulse">
                        LIVE
                      </span>
                    ) : null}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-bold text-sm text-ink truncate">{s.name}</h3>
                      <span className="shrink-0 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-gold/15 text-gold border border-gold/25">
                        {s.distance_km != null ? formatDistanceKm(s.distance_km) : "Distance unavailable"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-semibold text-ink-500 truncate">
                      <span className={open ? "text-emerald-700" : "text-red-600"}>{open ? "Open" : "Closed"}</span>
                      {` · ${deptLabel}`}
                      {s.mall_name ? ` · ${s.mall_name}` : ""}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-500 line-clamp-1">
                      {s.address ? `${s.address.split(",")[0]} · ` : ""}
                      {s.description || (isDemoCatalog ? "Preview merchant" : "Independent verified Peebee merchant")}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-ink-500">
                      <span className="flex items-center gap-1 text-gold">
                        <Truck className="h-3 w-3" aria-hidden /> {fulfilment}
                      </span>
                      <span>{formatEffectiveMinimum(s.min_order_amount)}</span>
                      {s.inventory_mode === "confirm_availability" && (
                        <span className="text-[10px] text-amber-700">Merchant confirms stock</span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}

          </div>
        )}
        {!loading && !error && directoryStatus.canLoadMore && (
          <div className="pt-2 text-center space-y-2">
            {moreError && <p role="alert" className="text-xs font-semibold text-red-700">{moreError}</p>}
            <button
              type="button"
              onClick={() => void handleLoadMore()}
              disabled={loadingMore}
              className="rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-6 py-2.5 text-xs font-bold text-ink shadow-[var(--shadow-card)] disabled:opacity-50"
            >
              {loadingMore ? "Loading more stores…" : moreError ? "Retry loading more stores" : "Load more stores"}
            </button>
          </div>
        )}
      </section>

      {/* SECONDARY: Optional Featured Items Discovery from Visible Stores */}
      {!loading && !error && filteredProducts.length > 0 && (
        <section className="space-y-3 pt-2" aria-label="Featured items from nearby stores">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold tracking-tight text-ink">Featured items from these stores</h2>
            <span className="text-xs font-medium text-ink-500">{filteredProducts.length} items</span>
          </div>
          <MarketFeaturedProducts products={filteredProducts} onAdd={handleAddToCart} />
          <div className="market-product-grid grid grid-cols-2">
            {filteredProducts.map((p) => (
              <MarketProductCard
                photoStyle
                key={p.id}
                product={p}
                fallbackCategory={undefined}
                onAdd={(v) => handleAddToCart(p, v)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Slide-in Shopping Cart Drawer */}
      <CartDrawer
        isOpen={cartDrawerOpen}
        onClose={() => setCartDrawerOpen(false)}
      />

      {/* Interactive TikTok-Style Live Stream Player Modal */}
      {activeLiveChannel && (
        <LiveStreamViewer
          channel={activeLiveChannel}
          pinnedProduct={pinnedProduct}
          onClose={() => setActiveLiveChannel(null)}
          onAddToCart={(item) => {
            handleAddToCart({
              id: item.id,
              title: item.title,
              price: item.price,
              store_id: activeLiveChannel.id,
              store_name: activeLiveChannel.name,
              image_url: item.image_url,
            });
            setActiveLiveChannel(null);
            setCartDrawerOpen(true);
          }}
        />
      )}
    </div>
  );
}
