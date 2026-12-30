"use client";

import { Building2, ChevronDown, RefreshCw, ShoppingBag, Store, Truck } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BottomDrawer } from "../../components/BottomDrawer";
import { BuySearchBar } from "../../components/buy/BuySearchBar";
import { BuyFilterSheet, activeFilterCount, radiusKmFromFilter, type BuyFilterValue } from "../../components/buy/BuyFilterSheet";
import { BuyProductCard } from "../../components/buy/BuyProductCard";
import { BuySection, BuyTrust } from "../../components/buy/BuyVertical";
import { api, errorMessage } from "../../lib/api";
import { retailDirectoryStatus } from "../../lib/retail-directory";
import { LiveStreamChannel, LiveStreamViewer, PinnedProduct } from "../../components/LiveStreamViewer";
import { CartDrawer } from "../../components/CartDrawer";
import { ShoppingExtras } from "../../components/shopping/ShoppingExtras";
import { useCustomerLocation, formatDistanceKm, haversineKm } from "../../lib/location";
import { addToCart as addMarketplaceCartItem, useCart } from "../../lib/cart";
import { type MarketVariant, defaultVariant } from "../../components/marketplace/MarketplaceUI";
import { useCollectionTitleFocus } from "../../components/shopping/collection";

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

/** The four department tiles on Stores. */
const STORE_KINDS: Array<{ id: DepartmentKey; label: string; image: string }> = [
  { id: "fashion", label: "Fashion", image: "/practice-buy/redesign/st-fashion.webp" },
  { id: "electronics", label: "Tech", image: "/practice-buy/redesign/st-tech.webp" },
  { id: "beauty", label: "Beauty", image: "/practice-buy/redesign/st-beauty.webp" },
  { id: "home_kitchen", label: "Home", image: "/practice-buy/redesign/st-home.webp" },
];
const MALL_PHOTOS = ["/practice-buy/redesign/st-mall1.webp", "/practice-buy/redesign/st-mall2.webp", "/practice-buy/redesign/st-mall3.webp"];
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

  useCollectionTitleFocus("stores-title");
  const [mallSheet, setMallSheet] = useState(false);
  const [filters, setFilters] = useState<BuyFilterValue>({});
  const [filterOpen, setFilterOpen] = useState(false);
  const inCart = useCart();
  const qty = (id: string) => inCart.items.filter((i) => i.productId === id).reduce((n, i) => n + i.quantity, 0);
  const radius = radiusKmFromFilter(filters);
  const nearStores = filteredStores.filter((st) => radius == null || st.distance_km == null || st.distance_km <= radius);
  const featuredStores = nearStores.filter((st) => st.banner_url || st.logo_url).slice(0, 6);
  const deptCount = (id: DepartmentKey) => stores.filter((st) => st.department === id).length;
  const selectedMall = malls.find((m) => m.id === selectedMallId) ?? null;

  return (
    <div className="buyx-page customer-nav-content-clearance mx-auto max-w-lg">
      <div className="buyx-title">
        <h1 id="stores-title" tabIndex={-1} className="outline-none">Stores</h1>
        {malls.length > 0 && (
          <button type="button" className="buyx-mallp" onClick={() => setMallSheet(true)} aria-haspopup="dialog">
            <Building2 size={16} strokeWidth={2.4} aria-hidden />{selectedMall ? selectedMall.name : "All malls"}<ChevronDown size={16} strokeWidth={2.4} aria-hidden />
          </button>
        )}
      </div>

      <div className="buyx-kinds" role="group" aria-label="Departments">
        {STORE_KINDS.map((k) => (
          <button key={k.id} type="button" aria-pressed={selectedDepartment === k.id} className={`buyx-kd${selectedDepartment === k.id ? " is-on" : ""}`} onClick={() => setSelectedDepartment(selectedDepartment === k.id ? "all" : k.id)}>
            <img src={k.image} alt="" />
            <span className="buyx-kd__gr" aria-hidden />
            {deptCount(k.id) > 0 && <span className="buyx-kd__n"><Store size={12} strokeWidth={2.6} aria-hidden />{deptCount(k.id)}</span>}
            <b>{k.label}</b>
          </button>
        ))}
      </div>

      <BuySearchBar
        tabs={RETAIL_DEPARTMENTS.map((d) => ({ id: d.id, label: d.label }))}
        activeId={selectedDepartment}
        onSelect={(id) => setSelectedDepartment(id as DepartmentKey)}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        ariaLabel="Retail departments"
        onFilterClick={() => setFilterOpen(true)}
        filterCount={activeFilterCount(filters)}
      />
      <ShoppingExtras />

      {error && (
        <div role="alert" className="buyx-empty" style={{ marginTop: 16 }}>
          <p>{error}</p>
          <button type="button" className="buyx-link" style={{ marginTop: 8 }} onClick={() => void loadData()}><RefreshCw className="mr-1 inline h-4 w-4" aria-hidden />Retry</button>
        </div>
      )}

      {featuredStores.length > 0 && (
        <BuySection title="Featured stores">
          <div className="buyx-row" role="list">
            {featuredStores.map((st) => {
              const open = st.open_now ?? truthy(st.is_open ?? 1);
              return (
                <Link key={st.id} href={`/store/${st.id}`} className="buyx-fs" role="listitem">
                  <span className="buyx-fs__cv block">
                    <img src={st.banner_url || st.logo_url || ""} alt="" loading="lazy" />
                    <span className="buyx-fs__gr" aria-hidden />
                    <span className={`buyx-os${open ? "" : " is-closed"}`}><i />{open ? "Open" : "Closed"}</span>
                    <span className="buyx-fs__lg">{st.logo_url ? <img src={st.logo_url} alt="" /> : <Store className="h-6 w-6" aria-hidden />}</span>
                  </span>
                  <span className="buyx-fs__bd block">
                    <span className="buyx-fs__nm block">{st.name}</span>
                    <span className="buyx-fs__mt">{[st.distance_km != null ? formatDistanceKm(st.distance_km) : null, st.mall_name].filter(Boolean).join(" · ") || DEPARTMENT_LABEL[st.department || "general"]}</span>
                    <span className="buyx-fs__tags">
                      <span>{DEPARTMENT_LABEL[st.department || "general"]?.split(" & ")[0]}</span>
                      {truthy(st.delivery_enabled ?? 1) ? <span className="is-gold"><Truck size={13} strokeWidth={2.4} aria-hidden />Delivery</span> : truthy(st.pickup_enabled) ? <span className="is-gold"><ShoppingBag size={13} strokeWidth={2.4} aria-hidden />Pickup</span> : null}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        </BuySection>
      )}

      {liveChannels.length > 0 && (
        <BuySection title="Live now">
          <div className="buyx-row" role="list">
            {liveChannels.map((c) => (
              <button key={c.id} type="button" role="listitem" className="buyx-live" onClick={() => handleOpenLive(c)} aria-label={`${c.name}, live now`}>
                <span className="buyx-live__av is-live">
                  {c.logo_url ? <img src={c.logo_url} alt="" /> : <span className="buyx-live__fb"><Store className="h-6 w-6" aria-hidden /></span>}
                  <span className="buyx-live__tag"><i />LIVE</span>
                </span>
                <span className="buyx-live__nm">{c.name.split(" ")[0]}</span>
              </button>
            ))}
          </div>
        </BuySection>
      )}

      {filteredProducts.length > 0 && (
        <BuySection title="New arrivals">
          <div className="buyx-grid" role="list">
            {filteredProducts.slice(0, 6).map((item) => (
              <div key={item.id} role="listitem">
                <BuyProductCard
                  product={{ ...item, store_name: item.store_name ?? null }}
                  inCart={qty(item.id)}
                  fallbackCategory="stores"
                  onAdd={(v) => handleAddToCart(item, v)}
                />
              </div>
            ))}
          </div>
        </BuySection>
      )}

      {malls.length > 0 && (
        <BuySection title="Malls">
          <div className="buyx-row" role="list">
            {malls.map((m, i) => (
              <button key={m.id} type="button" role="listitem" className={`buyx-ml${selectedMallId === m.id ? " is-on" : ""}`} onClick={() => setSelectedMallId(selectedMallId === m.id ? null : m.id)} aria-pressed={selectedMallId === m.id}>
                <img src={MALL_PHOTOS[i % MALL_PHOTOS.length]} alt="" loading="lazy" />
                <span className="buyx-ml__gr" aria-hidden />
                <span className="buyx-ml__ct"><Store size={13} strokeWidth={2.6} aria-hidden />{m.storeCount}</span>
                <span className="buyx-ml__tx"><b>{m.name}</b><small>{[m.area, m.city].filter(Boolean).join(", ")}</small></span>
              </button>
            ))}
          </div>
        </BuySection>
      )}

      <BuySection title="Stores near you" count={loading ? undefined : directoryStatus.count}>
        {loading ? (
          <div className="buyx-skel" aria-hidden="true"><i /><i /></div>
        ) : nearStores.length === 0 && !error ? (
          <div className="buyx-empty">
            <p className="font-semibold text-ink">{stores.length === 0 ? "No verified stores nearby in this department yet." : directoryStatus.emptyTitle}</p>
          </div>
        ) : (
          <div className="buyx-sl">
            {nearStores.map((st) => {
              const open = st.open_now ?? truthy(st.is_open ?? 1);
              return (
                <Link key={st.id} href={`/store/${st.id}`} className="buyx-sr">
                  <span className="buyx-sr__th">{st.logo_url || st.banner_url ? <img src={(st.banner_url || st.logo_url)!} alt="" loading="lazy" /> : <Store className="h-6 w-6" aria-hidden />}</span>
                  <span className="buyx-sr__b">
                    <span className="buyx-sr__t block">{st.name}</span>
                    <span className="buyx-sr__m block"><b className={open ? "buyx-open" : "buyx-closed"}>{open ? "Open" : "Closed"}</b> · {DEPARTMENT_LABEL[st.department || "general"]}</span>
                    <span className="buyx-sr__m block">{[truthy(st.delivery_enabled ?? 1) ? "Delivery" : null, truthy(st.pickup_enabled) ? "Pickup" : null].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="buyx-sr__r">
                    <small>{st.min_order_amount ? "Min" : ""}</small>
                    <b>{st.min_order_amount ? ugx(st.min_order_amount) : formatEffectiveMinimum(st.min_order_amount)}</b>
                    {st.distance_km != null && <span className="buyx-sr__km">{formatDistanceKm(st.distance_km)}</span>}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
        {moreError && <p role="alert" className="buyx-trust">{moreError}</p>}
        {!loading && !error && directoryStatus.canLoadMore && (
          <div className="buyx-more"><button type="button" onClick={() => void handleLoadMore()} disabled={loadingMore}>{loadingMore ? "Loading…" : "Show more stores"}</button></div>
        )}
      </BuySection>

      <BuyTrust />

      <BottomDrawer isOpen={mallSheet} onClose={() => setMallSheet(false)} title="Malls">
        <p className="mb-3 text-xs font-semibold text-ink-500">Location grouping · independent merchants</p>
        <div className="buyx-fsheet__chips">
          <button type="button" className={`buyx-chip${selectedMallId === null ? " is-on" : ""}`} aria-pressed={selectedMallId === null} onClick={() => { setSelectedMallId(null); setMallSheet(false); }}>All malls</button>
          {malls.map((m) => (
            <button key={m.id} type="button" className={`buyx-chip${selectedMallId === m.id ? " is-on" : ""}`} aria-pressed={selectedMallId === m.id} onClick={() => { setSelectedMallId(m.id); setMallSheet(false); }}>{m.name}</button>
          ))}
        </div>
      </BottomDrawer>
      <BuyFilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} value={filters} onChange={setFilters} resultCount={nearStores.length} />

      {/* Shopping Cart Drawer */}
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
