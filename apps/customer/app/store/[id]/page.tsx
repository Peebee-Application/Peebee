"use client";

import { MarketFeaturedProducts } from "../../../components/marketplace/MarketFeaturedProducts";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api, errorMessage } from "../../../lib/api";
import { LiveStreamChannel, LiveStreamViewer } from "../../../components/LiveStreamViewer";
import { FilterSearchBar } from "../../../components/FilterSearchBar";
import { useStickyExpand } from "../../../components/buy/motion";
import { MarketProductCard, defaultVariant, productPricing, softCard } from "../../../components/marketplace/MarketplaceUI";
import { addToCart } from "../../../lib/cart";
import { DigitalShelf } from "../../../components/marketplace/DigitalShelf";
import { ServiceShelf, type ServiceItem } from "../../../components/marketplace/ServiceShelf";
import { useCustomerLocation, formatDistanceKm, haversineKm } from "../../../lib/location";
import { StoreDetailsSheet, storeInitials } from "../../../components/store/StoreDetailsSheet";
import { formatDeliveryEta, storeOpenState, type StoreDetailsData } from "@peebee/shared";

interface StoreDetail {
  id: string;
  name: string;
  slug: string;
  category: "groceries" | "stores";
  sub_category?: string;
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
  delivery_enabled?: number | boolean;
  pickup_enabled?: number | boolean;
  min_order_amount?: number;
  is_live?: number | boolean;
  live_channel_title?: string | null;
  live_stream_url?: string | null;
  live_viewer_count?: number;
}

interface ProductVariant {
  id: string;
  title: string;
  price: number;
  compare_at_price?: number;
  inventory_quantity?: number;
}

interface StoreProduct {
  id: string;
  store_id: string;
  title: string;
  slug?: string;
  description: string | null;
  price: number;
  compare_at_price: number | null;
  badge?: string | null;
  image_url: string | null;
  category_name?: string | null;
  inventory_quantity?: number;
  has_variants?: number | boolean;
  variants?: ProductVariant[];
}

export default function StoreDetailPage() {
  const params = useParams();
  const storeId = params?.id as string;

  const [loading, setLoading] = useState(true);
  const [store, setStore] = useState<StoreDetail | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [digitalItems, setDigitalItems] = useState<any[]>([]);
  const [serviceItems, setServiceItems] = useState<ServiceItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  // "All", "Deals" (badged or discounted items) or one of the store's categories.
  const [activeChip, setActiveChip] = useState<string>("All");
  const [error, setError] = useState("");
  const [retryTick, setRetryTick] = useState(0);
  const [showLiveViewer, setShowLiveViewer] = useState(false);
  const [details, setDetails] = useState<StoreDetailsData | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const filterBarRef = useRef<HTMLDivElement>(null);

  const { lat: userLat, lng: userLng } = useCustomerLocation();
  useStickyExpand(filterBarRef, 70, Boolean(store));

  useEffect(() => {
    let active = true;

    async function loadData() {
      if (!storeId) return;
      setLoading(true);
      setError("");

      try {
        const [storeRes, productsRes] = await Promise.all([
          api.getMarketplaceStore(storeId, userLat, userLng),
          api.getMarketplaceStoreProducts(storeId),
        ]);

        if (!active) return;

        if (storeRes && storeRes.store) {
          const loadedStore: StoreDetail = storeRes.store;
          if (
            loadedStore.distance_km == null &&
            userLat != null &&
            userLng != null &&
            loadedStore.lat != null &&
            loadedStore.lng != null
          ) {
            loadedStore.distance_km =
              Math.round(haversineKm(userLat, userLng, Number(loadedStore.lat), Number(loadedStore.lng)) * 10) / 10;
          }
          setStore(loadedStore);
          setDetails(storeRes.details ?? null);
          setDigitalItems((storeRes as { digitalProducts?: any[] }).digitalProducts ?? []);
          setServiceItems((storeRes as { services?: ServiceItem[] }).services ?? []);
        } else {
          setError("Store not found");
        }

        if (productsRes && productsRes.products) {
          setProducts(productsRes.products);
        }
      } catch (err) {
        if (!active) return;
        setError(errorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    }

    loadData();
    return () => {
      active = false;
    };
  }, [storeId, userLat, userLng, retryTick]);

  const isDeal = (p: StoreProduct) => !!p.badge || (p.compare_at_price != null && p.compare_at_price > p.price);

  const filteredProducts = products.filter((p) => {
    if (activeChip === "Deals" && !isDeal(p)) return false;
    if (activeChip !== "All" && activeChip !== "Deals" && p.category_name !== activeChip) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const match =
        p.title.toLowerCase().includes(q) ||
        (p.description && p.description.toLowerCase().includes(q));
      if (!match) return false;
    }

    return true;
  });

  const categoryNames = Array.from(
    new Set(products.map((p) => p.category_name).filter((c): c is string => !!c)),
  );
  const chips = [
    "All",
    ...(products.some(isDeal) ? ["Deals"] : []),
    ...(categoryNames.length > 1 ? categoryNames : []),
  ];

  // Feature a product with a real discount on the price the card shows.
  const promoProduct = products.find((p) => productPricing(p).discount > 0) || products[0];
  const promoDefault = promoProduct ? defaultVariant(promoProduct) : undefined;

  // Same default as the product page: first variant when the product has variants.
  function addProduct(p: StoreProduct, chosen?: { id?: string; title?: string; price?: number; compare_at_price?: number | null; image_url?: string | null }) {
    const v = chosen ?? p.variants?.[0];
    addToCart({
      productId: p.id,
      storeId: p.store_id,
      storeName: store?.name || "Partner Store",
      storeSlug: store?.slug,
      title: p.title,
      variantId: v?.id,
      variantTitle: v?.title,
      price: v?.price ?? p.price,
      compareAtPrice: (v?.compare_at_price ?? p.compare_at_price) || undefined,
      imageUrl: chosen?.image_url || p.image_url || undefined,
      category: p.category_name || undefined,
      quantity: 1,
    });
  }

  if (loading) {
    return (
      <div className="flex min-h-[75vh] items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-3 border-gold border-t-transparent" />
          <p className="text-sm font-semibold text-ink-500">Opening store…</p>
        </div>
      </div>
    );
  }

  if (error || !store) {
    return (
      <div className="mx-auto max-w-md space-y-4 p-6 pt-10 text-center" role={error ? "alert" : undefined}>
        <h2 className="text-xl font-bold text-ink">{error ? "Could not load store" : "Store Not Found"}</h2>
        <p className="text-xs text-ink-500">
          {error || "The store you requested is not currently active."}
        </p>
        {error && <button type="button" onClick={() => setRetryTick((n) => n + 1)} className="rounded-full bg-gold px-6 py-3 text-xs font-bold text-ink-gold">Retry</button>}
        <Link
          href="/stores"
          className="inline-block rounded-full bg-gold px-6 py-3 text-xs font-bold text-ink-gold"
        >
          Browse Marketplace Stores
        </Link>
      </div>
    );
  }

  // The merchant's switch wins; within it, the opening hours (when set) say whether it's open right now.
  const openNow = !(store.is_open === 0 || store.is_open === false) && (details?.opening_hours ? storeOpenState(details.opening_hours).open : true);
  const deliveryEta = details?.delivery_eta && !(store.delivery_enabled === 0 || store.delivery_enabled === false)
    ? formatDeliveryEta(details.delivery_eta.min, details.delivery_eta.max)
    : null;

  const liveChannel: LiveStreamChannel = {
    id: store.id,
    name: store.name,
    slug: store.slug,
    logo_url: store.logo_url,
    banner_url: store.banner_url,
    category: store.category,
    live_channel_title: store.live_channel_title ?? null,
    live_stream_url: store.live_stream_url ?? null,
    live_viewer_count: store.live_viewer_count || 0,
  };

  return (
    <div className="mx-auto max-w-md bg-cream px-4 pb-8 pt-4 text-ink">
      {/* =========================================================================
          SCREEN 1: STOREFRONT HEADER (Inspiration Screen 1)
      ========================================================================= */}
      <header className="flex items-center gap-3 py-1">
        <div className="min-w-0 flex-1 text-left">
          <p className="truncate text-[10px] font-bold uppercase tracking-wider text-ink-500">
            {store.distance_km != null ? `${formatDistanceKm(store.distance_km)} · ` : ""}
            {store.address ? store.address.split(",")[0] : "Kampala, UG"}
          </p>
          <h1 className="truncate text-base font-extrabold leading-tight text-ink">
            {store.name}
          </h1>
          <p className="truncate text-[12px] font-semibold text-ink-500">
            <span className={openNow ? "text-green" : ""}>{openNow ? "Open" : "Closed"}</span>
            {store.delivery_enabled === 0 || store.delivery_enabled === false ? "" : " · Delivery"}
            {store.pickup_enabled ? " · Pickup" : ""}
            {" · Escrow"}
          </p>
        </div>
        {(() => {
          const avatar = (
            <>
              {store.logo_url ? (
                <img
                  src={store.logo_url}
                  alt=""
                  className="h-11 w-11 rounded-full object-cover border-2 border-gold/40 shadow-xs"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                    const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
                    if (fallback) fallback.style.display = "flex";
                  }}
                />
              ) : null}
              <span
                style={{ display: store.logo_url ? "none" : "flex" }}
                className="h-11 w-11 items-center justify-center rounded-full bg-gold/20 border-2 border-gold/40 font-bold text-gold text-sm shadow-xs"
                aria-hidden
              >
                {storeInitials(store.name)}
              </span>
            </>
          );
          return details?.sheet ? (
            <button
              type="button"
              className="ss-avatar"
              onClick={() => setSheetOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              aria-label={`About ${store.name}: hours, location and delivery`}
              data-testid="store-details-open"
            >
              {avatar}
            </button>
          ) : (
            <div className="shrink-0" role="img" aria-label={store.name}>{avatar}</div>
          );
        })()}
      </header>

      {/* Unified category filter + expanding search bar. */}
      <div ref={filterBarRef} className="buy-collection__bar mt-3" data-sticky-top-bar="">
        <FilterSearchBar
          tabs={chips.map((c) => ({ id: c, label: c }))}
          activeId={activeChip}
          onSelect={setActiveChip}
          query={searchQuery}
          onQueryChange={setSearchQuery}
          placeholder={`Search ${store.name}…`}
          ariaLabel="Store categories"
          searchAriaLabel={`Search ${store.name}`}
        />
      </div>

      {/* Live now: slim row instead of a full-width banner. */}
      {store.is_live ? (
        <button
          type="button"
          onClick={() => setShowLiveViewer(true)}
          className={`${softCard} mt-3 flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:scale-[0.99]`}
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-red-600">Live now</span>
            <span className="block truncate text-xs font-semibold text-ink">
              {store.live_channel_title || `${store.name} is live`}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-gold px-3 py-1.5 text-[11px] font-bold text-ink-gold">Watch</span>
        </button>
      ) : null}

      {/* =========================================================================
          2-COLUMN PRODUCT GRID
      ========================================================================= */}
      <section className="mt-3">
        <p className="mb-3 px-0.5 text-[11px] font-medium text-ink-500">
          {filteredProducts.length} item{filteredProducts.length === 1 ? "" : "s"}{deliveryEta ? ` · Delivery ${deliveryEta}` : ""}
        </p>

        {filteredProducts.length === 0 ? (
          <div className={`${softCard} space-y-2 p-8 text-center`}>
            <p className="text-sm font-bold text-ink">No items match your filter</p>
            <p className="text-xs text-ink-500">Try &quot;All&quot; or clear your search.</p>
            <button
              type="button"
              onClick={() => {
                setActiveChip("All");
                setSearchQuery("");
              }}
              className="mt-2 text-xs font-bold text-gold underline"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <MarketFeaturedProducts products={filteredProducts} fallbackCategory={store.category} onAdd={addProduct} />
            <div className="market-product-grid grid grid-cols-2">
              {filteredProducts.map((p) => (
                <MarketProductCard
                  photoStyle
                  key={p.id}
                  product={p}
                  fallbackCategory={store.category}
                  onAdd={(v) => addProduct(p, v)}
                />
              ))}
            </div>
          </>
        )}
      </section>

      <DigitalShelf items={digitalItems} />
      <ServiceShelf items={serviceItems} />

      {/* Live Stream Viewer Modal */}
      {showLiveViewer && (
        <LiveStreamViewer
          channel={liveChannel}
          onClose={() => setShowLiveViewer(false)}
          pinnedProduct={
            promoProduct
              ? {
                  id: promoProduct.id,
                  title: promoProduct.title,
                  // Pinned price = what Buy adds (the default option).
                  price: promoDefault?.price ?? promoProduct.price,
                  compare_at_price: (promoDefault ? promoDefault.compare_at_price : promoProduct.compare_at_price) || undefined,
                  image_url: promoProduct.image_url || undefined,
                  badge: promoProduct.badge || undefined,
                }
              : null
          }
          onAddToCart={() => {
            if (promoProduct) addProduct(promoProduct);
          }}
        />
      )}
      {details?.sheet && sheetOpen ? (
        <StoreDetailsSheet open onClose={() => setSheetOpen(false)} store={store} details={details} />
      ) : null}
    </div>
  );
}
