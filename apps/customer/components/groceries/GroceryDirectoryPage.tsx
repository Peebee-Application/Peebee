"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MapPin, RefreshCw, Search, Store, ShoppingBag, ShoppingBasket, ChevronRight, Clock, ShieldCheck } from "lucide-react";
import { getStoredCustomerCoordinates, formatDistanceKm } from "../../lib/location";
import { fetchGroceriesDirectory, type DirectoryEntity, type GroceryDirectoryMode } from "../../lib/groceries-api";

const COPY: Record<
  GroceryDirectoryMode,
  {
    title: string;
    placeholder: string;
    emptyTitle: string;
    emptyBody: string;
    disabledBody: string;
    FallbackIcon: typeof Store;
  }
> = {
  supermarkets: {
    title: "Supermarkets",
    placeholder: "Search supermarket name or branch…",
    emptyTitle: "No supermarkets found nearby",
    emptyBody: "Try changing your delivery location or clearing your search.",
    disabledBody: "Supermarkets ordering is currently paused by Peebee Admin.",
    FallbackIcon: ShoppingBag,
  },
  shops: {
    title: "Grocery Shops",
    placeholder: "Search grocery shop, stall, or area…",
    emptyTitle: "No grocery shops found nearby",
    emptyBody: "Independent grocery shops and verified produce stalls in your area will appear here.",
    disabledBody: "Grocery Shops ordering is currently paused by Peebee Admin.",
    FallbackIcon: Store,
  },
  markets: {
    title: "Markets",
    placeholder: "Search registered market or area…",
    emptyTitle: "No registered markets in this area",
    emptyBody: "Switch your delivery location to an active launch area such as Entebbe to browse Markets.",
    disabledBody: "Markets shopping is currently paused by Peebee Admin.",
    FallbackIcon: ShoppingBasket,
  },
};

export function GroceryDirectoryPage({ mode }: { mode: GroceryDirectoryMode }) {
  const cfg = COPY[mode];
  const [storedCoords, setStoredCoords] = useState<{ lat: number; lng: number } | null>(null);
  const lat = storedCoords?.lat ?? null;
  const lng = storedCoords?.lng ?? null;
  const locationLabel = storedCoords ? `Nearby (${storedCoords.lat.toFixed(3)}, ${storedCoords.lng.toFixed(3)})` : "";
  useEffect(() => {
    setStoredCoords(getStoredCustomerCoordinates());
  }, []);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<DirectoryEntity[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [radiusKm, setRadiusKm] = useState(15);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError("");
    fetchGroceriesDirectory(mode, { lat, lng, q: query }, ac.signal)
      .then((res) => {
        setEnabled(res.enabled);
        setRadiusKm(res.radiusKm);
        setItems(res.items || []);
      })
      .catch((err) => {
        if ((err as Error)?.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load directory.");
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => ac.abort();
  }, [mode, lat, lng, query, reloadTick]);

  const FallbackIcon = cfg.FallbackIcon;

  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 pb-28 pt-5" data-testid={`grocery-directory-${mode}`}>
      <h1 className="page-title">{cfg.title}</h1>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[rgb(var(--surface-muted))] px-3.5 py-2.5 text-xs text-ink-500">
        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden />
          <span className="truncate">{locationLabel || (lat != null ? `Nearby (${radiusKm} km radius)` : "Select your delivery location")}</span>
        </span>
        <Link href="/account" className="shrink-0 font-bold text-gold underline-offset-2 hover:underline">
          Change location
        </Link>
      </div>

      {mode === "markets" && (
        <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3.5 py-2.5 text-xs text-ink-500">
          <strong className="text-ink">Rider shops for you; prices are estimates.</strong> Choose a physical market to browse Peebee’s produce guide and set your budget.
        </div>
      )}

      <div className="field-box flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5">
        <Search className="h-4 w-4 shrink-0 text-ink-500" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={cfg.placeholder}
          aria-label={cfg.placeholder}
          className="w-full text-sm text-ink outline-none"
        />
      </div>

      {!enabled ? (
        <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-center text-sm text-ink-500">
          {cfg.disabledBody}
        </div>
      ) : error ? (
        <div role="alert" className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-center">
          <p className="text-sm font-semibold text-red-600">{error}</p>
          <button
            type="button"
            onClick={() => setReloadTick((n) => n + 1)}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-gold px-4 py-2 text-xs font-black text-ink-gold"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry
          </button>
        </div>
      ) : loading ? (
        <div className="space-y-3" aria-label={`Loading ${cfg.title}`}>
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-24 animate-pulse rounded-[24px] bg-[rgb(var(--surface-muted))]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-center">
          <FallbackIcon className="mx-auto mb-2 h-8 w-8 text-gold" aria-hidden />
          <p className="font-bold text-ink">{cfg.emptyTitle}</p>
          <p className="mt-1 text-xs text-ink-500">{cfg.emptyBody}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const href =
              item.entityType === "market"
                ? `/groceries/markets/${encodeURIComponent(item.id)}`
                : item.orderingEnabled
                  ? `/store/${encodeURIComponent(item.id)}`
                  : null;

            const body = (
              <div className="flex items-center gap-3.5">
                <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[18px] bg-[rgb(var(--surface-muted))]">
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" />
                  ) : (
                    <FallbackIcon className="h-6 w-6 text-gold" aria-hidden />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[16px] font-bold text-ink">{item.name}</p>
                    {item.claimStatus === "verified" && <ShieldCheck className="h-4 w-4 shrink-0 text-green-600" aria-label="Verified" />}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-ink-500">
                    {[item.branchLabel, item.address || item.area].filter(Boolean).join(" · ") || "Location details pending"}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                    {item.distanceKm != null && (
                      <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-ink">
                        {formatDistanceKm(item.distanceKm)}
                      </span>
                    )}
                    {item.entityType === "market" ? (
                      <>
                        <span className="rounded-full bg-gold/15 px-2 py-0.5 text-ink">
                          Shopping fee UGX {Number(item.defaultShoppingFee ?? 3000).toLocaleString()}
                        </span>
                        <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-ink-500">
                          {item.guideCount ?? 0} guide items
                        </span>
                      </>
                    ) : item.orderingEnabled ? (
                      <>
                        <span className={`rounded-full px-2 py-0.5 ${item.openStatus === "open" ? "bg-green-600/15 text-green-700 dark:text-green-300" : "bg-[rgb(var(--surface-muted))] text-ink-500"}`}>
                          {item.openStatus === "open" ? "Open" : item.openStatus === "closed" ? "Closed" : "Hours unconfirmed"}
                        </span>
                        {item.entityType === "grocery_shop" && (
                          <span className="rounded-full bg-gold/15 px-2 py-0.5 text-ink">
                            {item.inventoryMode === "confirm_availability" ? "Confirm availability" : "In-stock catalog"}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-ink-500">
                        Directory listing · Not yet taking Peebee orders
                      </span>
                    )}
                  </div>
                  {item.entityType === "market" && item.marketDaysLabel && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-ink-500">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden /> {item.marketDaysLabel}
                    </p>
                  )}
                </div>
                {href && <ChevronRight className="h-5 w-5 shrink-0 text-ink-500" aria-hidden />}
              </div>
            );

            return href ? (
              <Link
                key={item.id}
                href={href}
                data-testid={`directory-item-${item.id}`}
                className="block rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 shadow-[var(--shadow-card)] transition hover:shadow-[var(--shadow-card-hover)] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-gold active:scale-[0.99]"
              >
                {body}
              </Link>
            ) : (
              <div
                key={item.id}
                data-testid={`directory-item-${item.id}`}
                className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 opacity-85"
              >
                {body}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
