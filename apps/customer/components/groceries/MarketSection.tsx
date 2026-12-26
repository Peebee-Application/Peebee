"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin, ShoppingBasket, Store, CheckCircle2 } from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://api.peebee.online";

type MarketSummary = {
  id: string;
  slug: string;
  name: string;
  area: string;
  city: string;
  address: string | null;
  default_shopping_fee: number;
  guide_count: number;
  affiliated_vendor_count: number;
};

type MarketGuide = {
  id: string;
  variant_id: string;
  variant_label: string;
  family_name: string;
  category: string;
  unit_label: string;
  unit_approximate: number;
  min_price_ugx: number;
  max_price_ugx: number;
  availability_signal: string;
  guide_source: string;
  guide_updated_at: string;
};

type GroceryHomePayload = {
  settings: {
    supermarketsEnabled: boolean;
    shopsEnabled: boolean;
    marketEnabled: boolean;
  };
  supermarkets: Array<{ id: string; name: string; address: string | null; is_open: number; min_order_amount: number }>;
  groceryShops: Array<{ id: string; name: string; address: string | null; service_area: string | null; inventory_mode: string; is_open: number }>;
  markets: MarketSummary[];
};

export type GroceryEntryMode = "supermarkets" | "shops" | "market";

export function GroceryModeHub({
  activeMode,
  onModeChange,
}: {
  activeMode: GroceryEntryMode;
  onModeChange: (mode: GroceryEntryMode) => void;
}) {
  const router = useRouter();
  const [home, setHome] = useState<GroceryHomePayload | null>(null);
  const [selectedMarket, setSelectedMarket] = useState<MarketSummary | null>(null);
  const [guides, setGuides] = useState<MarketGuide[]>([]);
  const [basket, setBasket] = useState<Record<string, { guide: MarketGuide; qty: number }>>({});
  const [destinationArea, setDestinationArea] = useState("Entebbe");
  const [allowOutside, setAllowOutside] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`${API_BASE}/v1/groceries/home`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setHome(data as GroceryHomePayload);
      })
      .catch(() => {});
  }, []);

  async function openMarket(m: MarketSummary) {
    setSelectedMarket(m);
    setBasket({});
    setError("");
    try {
      const res = await fetch(`${API_BASE}/v1/groceries/markets/${m.id}`, { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setGuides(data.guides || []);
      }
    } catch {
      setGuides([]);
    }
  }

  function adjustBasket(g: MarketGuide, delta: number) {
    setBasket((prev) => {
      const curr = prev[g.variant_id]?.qty ?? 0;
      const next = Math.max(0, Number((curr + delta).toFixed(2)));
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[g.variant_id];
        return copy;
      }
      return { ...prev, [g.variant_id]: { guide: g, qty: next } };
    });
  }

  const basketItems = Object.values(basket);
  const estimatedBudget = basketItems.reduce((sum, it) => sum + Math.round(it.guide.max_price_ugx * it.qty), 0);

  async function placeMarketOrder() {
    if (!selectedMarket || basketItems.length === 0) return;
    setSubmitting(true);
    setError("");
    try {
      const token = typeof window !== "undefined" ? localStorage.getItem("peebee_token") : null;
      const res = await fetch(`${API_BASE}/v1/groceries/markets/${selectedMarket.id}/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          title: `${selectedMarket.name} Basket`,
          items: basketItems.map((b) => ({
            variantId: b.guide.variant_id,
            name: b.guide.variant_label,
            quantity: b.qty,
            unitLabel: b.guide.unit_label,
            estimatedUnitPrice: b.guide.max_price_ugx,
            allowSubstitution: true,
          })),
          approvedBudgetUgx: Math.max(1000, estimatedBudget),
          destinationArea: destinationArea.trim() || "Entebbe",
          allowOutsideMarket: allowOutside,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || data.error || "Sign in to place a Market order.");
        return;
      }
      if (data.order?.id) {
        router.push(`/orders/${data.order.id}/pay`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create market order.");
    } finally {
      setSubmitting(false);
    }
  }

  const allTabs: Array<{ id: GroceryEntryMode; label: string; enabled: boolean }> = [
    { id: "supermarkets", label: "Supermarkets", enabled: home?.settings?.supermarketsEnabled ?? true },
    { id: "shops", label: "Grocery Shops", enabled: home?.settings?.shopsEnabled ?? true },
    { id: "market", label: "Market", enabled: home?.settings?.marketEnabled ?? true },
  ];
  const tabs = allTabs.filter((t) => t.enabled);

  return (
    <section className="space-y-4">
      <div className="filter-bar" role="tablist" aria-label="Groceries entry points">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeMode === tab.id}
            data-active={activeMode === tab.id ? "true" : undefined}
            onClick={() => onModeChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeMode === "shops" && home && (
        <div className="space-y-2.5">
          <p className="text-xs text-ink-500">
            Independent shops, vegetable stalls, and local grocery sellers. Confirm-availability shops verify exact stock before committing your order.
          </p>
          {home.groceryShops.length === 0 ? (
            <div className="shop-empty">No independent Grocery Shops listed in this area yet.</div>
          ) : (
            <div className="space-y-2.5">
              {home.groceryShops.map((shop) => (
                <a
                  key={shop.id}
                  href={`/store/${shop.id}`}
                  className="flex items-center justify-between gap-3 rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-ink">{shop.name}</p>
                    <p className="text-xs text-ink-500">
                      {shop.service_area || shop.address || "Local grocery seller"} ·{" "}
                      {shop.inventory_mode === "confirm_availability" ? "Confirm availability" : "In-stock catalog"}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${shop.is_open ? "bg-green-600/15 text-green-700" : "bg-[rgb(var(--surface-muted))] text-ink-500"}`}>
                    {shop.is_open ? "Open" : "Closed"}
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {activeMode === "market" && home && (
        <div className="space-y-4">
          <div className="rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 text-xs text-ink-500">
            <strong className="text-ink">Market shopping:</strong> Pick a registered physical market and your budget. Prices shown are dated indicative guides — your Peebee rider sources fresh produce on the ground and reconciles every line.
          </div>

          <div className="grid gap-3">
            {home.markets.map((m) => {
              const active = selectedMarket?.id === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => void openMarket(m)}
                  className={`flex items-center justify-between gap-3 rounded-[20px] border p-4 text-left transition ${
                    active ? "border-gold bg-gold/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-bold text-ink">
                      <Store className="h-4 w-4 text-gold" /> {m.name}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-500">
                      <MapPin className="h-3.5 w-3.5" /> {m.area}, {m.city} · Shopping fee UGX {Number(m.default_shopping_fee || 0).toLocaleString()}
                    </p>
                    <p className="mt-1 text-xs text-ink-500">
                      {m.guide_count} guide items · {m.affiliated_vendor_count} verified stalls
                    </p>
                  </div>
                  {active && <CheckCircle2 className="h-5 w-5 shrink-0 text-gold" />}
                </button>
              );
            })}
          </div>

          {selectedMarket && (
            <div className="space-y-3 rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-ink">{selectedMarket.name} — Indicative Guide</h3>
                <span className="text-xs text-ink-500">Guide prices, not fixed store stock</span>
              </div>

              <div className="space-y-2.5">
                {guides.map((g) => {
                  const qty = basket[g.variant_id]?.qty ?? 0;
                  return (
                    <div key={g.id} className="flex items-center justify-between gap-3 rounded-2xl bg-[rgb(var(--surface-muted))] p-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-ink">{g.variant_label}</p>
                        <p className="text-xs text-ink-500">
                          UGX {g.min_price_ugx.toLocaleString()}–{g.max_price_ugx.toLocaleString()} / {g.unit_label}
                          {g.unit_approximate ? " (approx.)" : ""} · {g.availability_signal}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {qty > 0 && (
                          <button type="button" onClick={() => adjustBasket(g, -0.5)} className="h-8 w-8 rounded-full bg-[rgb(var(--surface-card))] font-bold text-ink">
                            −
                          </button>
                        )}
                        {qty > 0 && <span className="min-w-[2.2rem] text-center text-xs font-bold text-ink">{qty}</span>}
                        <button type="button" onClick={() => adjustBasket(g, qty === 0 ? 1 : 0.5)} className="h-8 w-8 rounded-full bg-gold font-bold text-ink-gold">
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {basketItems.length > 0 && (
                <div className="space-y-3 border-t border-[var(--border-faint)] pt-3">
                  <label className="block space-y-1 text-xs font-semibold text-ink">
                    <span>Delivery area</span>
                    <input
                      value={destinationArea}
                      onChange={(e) => setDestinationArea(e.target.value)}
                      placeholder="e.g. Entebbe, Bugonga"
                      className="w-full rounded-xl px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-ink-500">
                    <input type="checkbox" checked={allowOutside} onChange={(e) => setAllowOutside(e.target.checked)} />
                    Allow rider to use a nearby verified stall outside {selectedMarket.name} if an item is unavailable
                  </label>
                  {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void placeMarketOrder()}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-gold py-3 text-sm font-black text-ink-gold disabled:opacity-50"
                  >
                    <ShoppingBasket className="h-4 w-4" />
                    {submitting ? "Creating Market order…" : `Order from ${selectedMarket.name} · Budget UGX ${estimatedBudget.toLocaleString()}`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
