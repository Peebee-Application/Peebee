"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://api.peebee.online";

type HardwareCard = {
  key: string;
  slug: string;
  enabled: boolean;
  label: string;
  imageUrl: string;
};

type HardwareCategory = {
  id: string;
  slug: string;
  label: string;
  imageUrl: string | null;
};

type HardwareProduct = {
  id: string;
  title: string;
  price: number;
  compare_at_price?: number | null;
  image_url?: string | null;
  storeName?: string;
  sizeClass?: string | null;
  requiresVehicle?: string | null;
};

type HardwareStore = {
  id: string;
  name: string;
  slug: string;
  address?: string | null;
  distanceKm?: number | null;
  openNow?: boolean;
  minOrderAmount?: number;
  deliveryTypeLabels?: string[];
};

export default function HardwarePage() {
  const [cards, setCards] = useState<HardwareCard[]>([]);
  const [categories, setCategories] = useState<HardwareCategory[]>([]);
  const [hero, setHero] = useState<{ title: string; source: string; items: HardwareProduct[] } | null>(null);
  const [deals, setDeals] = useState<HardwareProduct[]>([]);
  const [stores, setStores] = useState<HardwareStore[]>([]);
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [searchResults, setSearchResults] = useState<HardwareProduct[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(`${API_BASE}/v1/hardware/home`);
        if (!res.ok) {
          setError("Hardware is temporarily unavailable.");
          return;
        }
        const data = await res.json();
        setCards((data.cards || []).filter((c: HardwareCard) => c.enabled));
        setCategories(data.categories || []);
        setHero(data.hero || null);
        setDeals(data.deals || []);
        setStores(data.stores || []);
      } catch {
        setError("Could not load Hardware.");
      }
    })();
  }, []);

  async function runSearch(nextQuery: string, nextCategory: string) {
    const trimmed = nextQuery.trim();
    if (!trimmed && !nextCategory) {
      setSearchResults(null);
      return;
    }
    const params = new URLSearchParams();
    if (trimmed) params.set("q", trimmed);
    if (nextCategory) params.set("category", nextCategory);
    const res = await fetch(`${API_BASE}/v1/hardware/search?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setSearchResults(data.items || []);
    }
  }

  return (
    <main className="mx-auto max-w-lg space-y-5 px-4 pb-28 pt-4">
      <h1 className="page-title">Hardware</h1>

      {error && <p className="text-sm text-red-700">{error}</p>}

      {cards.length > 0 && (
        <section className="grid grid-cols-3 gap-2.5">
          {cards.map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setSelectedCategory(card.slug);
                void runSearch(query, card.slug);
              }}
              className="overflow-hidden rounded-2xl border border-black/10 bg-surface-raised text-left"
            >
              <img src={card.imageUrl} alt={card.label} className="h-20 w-full object-cover" />
              <div className="px-2 py-1.5 text-xs font-semibold text-ink">{card.label}</div>
            </button>
          ))}
        </section>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch(query, selectedCategory);
        }}
        className="field-box flex items-center gap-2 rounded-xl px-3 py-2"
      >
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search cement, tools, paint..."
          className="w-full text-sm outline-none"
        />
        <button type="submit" className="text-xs font-semibold text-ink">
          Search
        </button>
      </form>

      {categories.length > 0 && (
        <div className="filter-bar flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Hardware categories">
          <button
            type="button"
            role="tab"
            aria-selected={!selectedCategory}
            onClick={() => {
              setSelectedCategory("");
              void runSearch(query, "");
            }}
          >
            All
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat.slug}
              onClick={() => {
                setSelectedCategory(cat.slug);
                void runSearch(query, cat.slug);
              }}
            >
              {cat.label}
            </button>
          ))}
        </div>
      )}

      {searchResults && (
        <section className="space-y-2">
          <h2 className="text-base font-bold text-ink">Results ({searchResults.length})</h2>
          <div className="grid grid-cols-2 gap-3">
            {searchResults.map((p) => (
              <div key={p.id} className="rounded-2xl border border-black/10 p-2.5">
                {p.image_url && <img src={p.image_url} alt={p.title} className="h-24 w-full rounded-xl object-cover" />}
                <div className="mt-2 text-sm font-semibold text-ink">{p.title}</div>
                <div className="text-xs opacity-70">{p.storeName}</div>
                <div className="mt-1 text-sm font-bold text-ink">UGX {Number(p.price).toLocaleString()}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {!searchResults && hero && hero.items.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-bold text-ink">{hero.title}</h2>
          <div className="grid grid-cols-2 gap-3">
            {hero.items.slice(0, 4).map((p) => (
              <div key={p.id} className="rounded-2xl border border-black/10 p-2.5">
                {p.image_url && <img src={p.image_url} alt={p.title} className="h-24 w-full rounded-xl object-cover" />}
                <div className="mt-2 text-sm font-semibold text-ink">{p.title}</div>
                <div className="mt-1 text-sm font-bold text-ink">UGX {Number(p.price).toLocaleString()}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {!searchResults && deals.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-bold text-ink">Deals</h2>
          <div className="grid grid-cols-2 gap-3">
            {deals.slice(0, 6).map((p) => (
              <div key={p.id} className="rounded-2xl border border-black/10 p-2.5">
                {p.image_url && <img src={p.image_url} alt={p.title} className="h-24 w-full rounded-xl object-cover" />}
                <div className="mt-2 text-sm font-semibold text-ink">{p.title}</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-sm font-bold text-ink">UGX {Number(p.price).toLocaleString()}</span>
                  {p.compare_at_price && (
                    <span className="text-xs line-through opacity-60">UGX {Number(p.compare_at_price).toLocaleString()}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-base font-bold text-ink">Hardware stores near you</h2>
        {stores.length === 0 ? (
          <p className="text-sm opacity-70">No approved hardware stores yet.</p>
        ) : (
          <div className="space-y-2.5">
            {stores.map((s) => (
              <Link
                key={s.id}
                href={`/store/${s.slug}`}
                className="block rounded-2xl border border-black/10 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{s.name}</span>
                  <span className="text-xs font-medium opacity-75">{s.openNow ? "Open" : "Closed"}</span>
                </div>
                <div className="mt-0.5 text-xs opacity-70">
                  {s.address || "Kampala"}
                  {s.distanceKm != null ? ` · ${s.distanceKm} km` : ""}
                  {s.minOrderAmount ? ` · Min UGX ${s.minOrderAmount.toLocaleString()}` : ""}
                </div>
                {s.deliveryTypeLabels && s.deliveryTypeLabels.length > 0 && (
                  <div className="mt-1 text-xs font-medium text-ink opacity-85">
                    {s.deliveryTypeLabels.join(" · ")}
                  </div>
                )}
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
