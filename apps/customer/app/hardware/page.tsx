"use client";

import { Clock, Flame, Percent, Star, type LucideIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { BuyFilterSheet, activeFilterCount, type BuyFilterValue } from "../../components/buy/BuyFilterSheet";
import { BuyProductCard } from "../../components/buy/BuyProductCard";
import { BuySearchBar } from "../../components/buy/BuySearchBar";
import { BuyCategoryIcons, BuyHeroRow, BuyNearList, BuySection, BuyThreeCards, BuyTitleRow, BuyTrust, useMultiCartGuard } from "../../components/buy/BuyVertical";
import { fetchHardwareHome, fetchHardwareSearch, type HardwareHome, type HardwareProduct } from "../../lib/buy-redesign";
import { useCustomerLocation } from "../../lib/location";

const PHOTO: Record<string, string> = {
  building: "/practice-buy/redesign/hw-building.webp",
  tools: "/practice-buy/redesign/hw-tools.webp",
  garden: "/practice-buy/redesign/hw-garden.webp",
};
const SOURCE_ICON: Record<string, LucideIcon> = { bestsellers: Flame, on_sale: Percent, featured: Star, recently_bought: Clock };
const SORT_PARAM: Record<string, string> = { "Lowest price": "price_asc", Newest: "newest" };

/** The default card art is a line icon; the redesigned cards want photos. */
const cardImage = (key: string, url: string) => (!url || url.startsWith("/practice-buy/hardware/") ? PHOTO[key] ?? url : url);

export default function HardwarePage() {
  return <Suspense fallback={null}><HardwareHomeScreen /></Suspense>;
}

function HardwareHomeScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { lat, lng } = useCustomerLocation();
  const [home, setHome] = useState<HardwareHome | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const category = params.get("cat") ?? "";
  const [filters, setFilters] = useState<BuyFilterValue>({});
  const [filterOpen, setFilterOpen] = useState(false);
  const [results, setResults] = useState<HardwareProduct[] | null>(null);
  const guard = useMultiCartGuard();

  useEffect(() => {
    const ctrl = new AbortController();
    fetchHardwareHome({ lat, lng }, ctrl.signal)
      .then((h) => { setHome(h); setError(false); })
      .catch((e: unknown) => { if ((e as { name?: string }).name !== "AbortError") setError(true); });
    return () => ctrl.abort();
  }, [lat, lng]);

  const searching = query.trim().length > 0 || category !== "" || activeFilterCount(filters) > 0;
  const sort = SORT_PARAM[filters.sort?.[0] ?? ""];
  useEffect(() => {
    if (!searching) return;
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      fetchHardwareSearch({ q: query, category, sort }, ctrl.signal).then((r) => setResults(r.items ?? [])).catch(() => setResults([]));
    }, 220);
    return () => { window.clearTimeout(id); ctrl.abort(); };
  }, [searching, query, category, sort]);

  const categories = home?.categories ?? [];
  const tabs = useMemo(() => [{ id: "", label: "All" }, ...categories.map((c) => ({ id: c.slug, label: c.label }))], [categories]);
  const setCategory = (slug: string) => router.replace(slug ? `/hardware?cat=${encodeURIComponent(slug)}` : "/hardware", { scroll: false });

  const card = (p: HardwareProduct, size: "compact" | "featured" = "compact", tag?: string | null) => (
    <div key={p.id} role="listitem" className={size === "featured" ? "buyx-rowcard buyx-rowcard--big" : "buyx-rowcard"}>
      <BuyProductCard
        product={{ ...p, store_name: p.storeName ?? p.store_name ?? null }}
        size={size}
        tag={tag}
        fallbackCategory="hardware"
        href={p.href}
        onAdd={() => guard.add({ productId: p.id, storeId: p.store_id ?? "", storeName: p.storeName ?? p.store_name, title: p.title, price: Number(p.price) || 0, compareAtPrice: p.compare_at_price ?? undefined, imageUrl: p.image_url ?? undefined, category: "hardware" })}
      />
    </div>
  );

  const hero = home?.hero;
  const HeroIcon = SOURCE_ICON[hero?.source ?? "featured"] ?? Star;
  const cards = (home?.cards ?? []).filter((c) => c.enabled).map((c) => ({ key: c.key, label: c.label, image: cardImage(c.key, c.imageUrl), href: `/hardware?cat=${encodeURIComponent(c.slug)}` }));

  if (home && home.enabled === false) {
    return (
      <div className="buyx-page customer-nav-content-clearance mx-auto max-w-lg">
        <BuyTitleRow title="Hardware" id="hardware-title" />
        <p className="buyx-empty" style={{ marginTop: 16 }}>Hardware isn&rsquo;t open in your area yet.</p>
      </div>
    );
  }

  return (
    <div className="buyx-page customer-nav-content-clearance mx-auto max-w-lg" data-testid="hardware-home">
      <BuyTitleRow title="Hardware" id="hardware-title" />
      <BuyThreeCards cards={cards} />
      <BuySearchBar
        tabs={tabs}
        activeId={category}
        onSelect={setCategory}
        query={query}
        onQueryChange={setQuery}
        ariaLabel="Hardware categories"
        onFilterClick={() => setFilterOpen(true)}
        filterCount={activeFilterCount(filters)}
      />

      {error && !home && <p className="buyx-empty" role="alert" style={{ marginTop: 16 }}>Couldn&rsquo;t load Hardware. Pull to refresh or try again soon.</p>}
      {!home && !error && <div className="buyx-skel" style={{ marginTop: 20 }} aria-hidden="true"><i /><i /></div>}

      {searching ? (
        <BuySection title={results == null ? "Searching…" : `${results.length} result${results.length === 1 ? "" : "s"}`} label="Hardware results">
          {results && results.length === 0 ? <p className="buyx-empty">Nothing matches yet. Try another word or category.</p> : (
            <div className="buyx-grid" role="list">{(results ?? []).map((p) => card(p))}</div>
          )}
        </BuySection>
      ) : home && (
        <>
          {hero && hero.items.length > 0 && (
            <BuyHeroRow title={hero.title} icon={HeroIcon}>
              {hero.items.slice(0, 6).map((p, i) => card(p, "featured", hero.source === "bestsellers" ? `#${i + 1}` : null))}
            </BuyHeroRow>
          )}
          {categories.length > 0 && (
            <BuySection title="Categories">
              <BuyCategoryIcons items={categories.map((c) => ({ key: c.slug, label: c.label.replace(/ & aggregates| materials/i, ""), image: c.imageUrl }))} activeKey={category} onPick={setCategory} />
            </BuySection>
          )}
          {home.deals.length > 0 && (
            <BuySection title="Deals today">
              <div className="buyx-row" role="list">{home.deals.slice(0, 8).map((p) => card(p))}</div>
            </BuySection>
          )}
          {home.stores.length > 0 ? (
            <BuySection title="Hardware stores near you">
              <BuyNearList stores={home.stores.slice(0, 4).map((s) => ({
                id: s.id, name: s.name, image: s.banner_url ?? s.logo_url ?? null, open: s.openNow, distanceKm: s.distanceKm,
                line: [...(s.deliveryTypeLabels ?? []).slice(0, 2).map((l, i) => (i === 0 ? `${l} delivery` : l)), "Pickup"].join(" · "),
              }))} />
            </BuySection>
          ) : (
            <p className="buyx-empty" style={{ marginTop: 24 }}>No approved hardware stores near you yet.</p>
          )}
        </>
      )}
      <BuyTrust />
      <BuyFilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} value={filters} onChange={setFilters} resultCount={searching && results ? results.length : undefined} />
      {guard.sheet}
    </div>
  );
}
