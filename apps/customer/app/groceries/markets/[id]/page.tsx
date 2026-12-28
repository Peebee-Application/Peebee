"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Minus, Plus, RefreshCw, Search, ShoppingBasket } from "lucide-react";
import { useCustomerLocation } from "../../../../lib/location";
import {
  createMarketOrder,
  fetchMarketDetail,
  GroceriesApiError,
  type MarketDetailGuide,
  type MarketDetailResponse,
} from "../../../../lib/groceries-api";

type BasketLine = {
  guide: MarketDetailGuide;
  quantity: number;
  maxUnitPrice: number;
  allowSubstitution: boolean;
  qualityNote: string;
};

export default function MarketDetailPage() {
  const params = useParams();
  const router = useRouter();
  const marketId = String(params?.id ?? "");
  const { lat, lng, label: locLabel } = useCustomerLocation();

  const [detail, setDetail] = useState<MarketDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);

  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [basket, setBasket] = useState<Record<string, BasketLine>>({});
  const [customBudgetUgx, setCustomBudgetUgx] = useState<string>("");
  const [destinationArea, setDestinationArea] = useState(locLabel || "Entebbe");
  const [destinationAddress, setDestinationAddress] = useState("");
  const [allowOutsideMarket, setAllowOutsideMarket] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const idempotencyKeyRef = useRef<string>("");

  useEffect(() => {
    if (locLabel && destinationArea === "Entebbe") setDestinationArea(locLabel);
  }, [locLabel, destinationArea]);

  useEffect(() => {
    if (!marketId) return;
    const ac = new AbortController();
    setLoading(true);
    setError("");
    fetchMarketDetail(marketId, ac.signal)
      .then((res) => {
        setDetail(res);
      })
      .catch((err) => {
        if ((err as Error)?.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load market catalogue.");
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => ac.abort();
  }, [marketId, reloadTick]);

  const categories = useMemo(() => {
    const set = new Set<string>(["All"]);
    for (const g of detail?.guides ?? []) {
      if (g.category) set.add(g.category);
    }
    return Array.from(set);
  }, [detail]);

  const filteredGuides = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (detail?.guides ?? []).filter((g) => {
      if (category !== "All" && g.category !== category) return false;
      if (!q) return true;
      return `${g.variant_label} ${g.family_name} ${g.category} ${g.variety ?? ""} ${g.color_label ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [detail, category, query]);

  function adjustItem(g: MarketDetailGuide, direction: 1 | -1) {
    const step = Number(g.quantity_step) > 0 ? Number(g.quantity_step) : 1;
    const minQ = Number(g.min_quantity) > 0 ? Number(g.min_quantity) : step;
    idempotencyKeyRef.current = "";
    setBasket((prev) => {
      const existing = prev[g.variant_id];
      const nextQty = existing
        ? Number((existing.quantity + direction * step).toFixed(2))
        : direction > 0
          ? minQ
          : 0;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[g.variant_id];
        return copy;
      }
      const qualityOptions: string[] = (() => {
        try {
          const arr = JSON.parse(g.quality_options_json || "[]");
          return Array.isArray(arr) ? arr.map(String) : [];
        } catch {
          return [];
        }
      })();
      return {
        ...prev,
        [g.variant_id]: existing
          ? { ...existing, quantity: nextQty }
          : {
              guide: g,
              quantity: nextQty,
              maxUnitPrice: g.max_price_ugx,
              allowSubstitution: true,
              qualityNote: qualityOptions[0] ?? "",
            },
      };
    });
  }

  function updateLine(variantId: string, patch: Partial<BasketLine>) {
    idempotencyKeyRef.current = "";
    setBasket((prev) => (prev[variantId] ? { ...prev, [variantId]: { ...prev[variantId], ...patch } } : prev));
  }

  const lines = Object.values(basket);
  const guideSubtotal = lines.reduce((sum, l) => sum + Math.round(l.maxUnitPrice * l.quantity), 0);
  const effectiveBudget = Math.max(1000, customBudgetUgx.trim() ? Math.round(Number(customBudgetUgx) || 0) : guideSubtotal);
  const feeEstimate = detail?.feeEstimate;
  const feesKnown = Boolean(feeEstimate && Number.isSafeInteger(feeEstimate.shoppingFee) && feeEstimate.shoppingFee >= 0
    && Number.isSafeInteger(feeEstimate.deliveryFee) && feeEstimate.deliveryFee >= 0);

  async function handleCheckout() {
    if (!detail || lines.length === 0 || !feesKnown || !feeEstimate) return;
    setSubmitting(true);
    setSubmitError("");
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `mkt-${Date.now()}`;
    }
    try {
      const res = await createMarketOrder(
        detail.market.id,
        {
          title: `${detail.market.name} Basket`,
          items: lines.map((l) => ({
            variantId: l.guide.variant_id,
            name: l.guide.variant_label,
            quantity: l.quantity,
            unitLabel: l.guide.unit_label,
            estimatedUnitPrice: l.guide.max_price_ugx,
            maxUnitPrice: l.maxUnitPrice,
            allowSubstitution: l.allowSubstitution,
            note: l.qualityNote || undefined,
          })),
          approvedBudgetUgx: effectiveBudget,
          expectedFees: feeEstimate,
          destinationArea: destinationArea.trim() || "Entebbe",
          destinationAddress: destinationAddress.trim() || undefined,
          destinationLat: lat ?? undefined,
          destinationLng: lng ?? undefined,
          allowOutsideMarket,
        },
        idempotencyKeyRef.current,
      );
      if (res.order?.id) {
        router.push(`/orders/${encodeURIComponent(res.order.id)}/pay`);
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not submit Market order.");
      if (err instanceof GroceriesApiError && err.code === "market_fee_changed") {
        // The API refused the old estimate before creating an order. The next click is separate consent.
        idempotencyKeyRef.current = "";
        setDetail((prev) => prev ? { ...prev, feeEstimate: undefined } : prev);
        setReloadTick((n) => n + 1);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 pb-32 pt-5" data-testid="market-detail-page">
      <h1 className="page-title">{detail?.market.name || "Market"}</h1>

      {detail && (
        <div className="space-y-1 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 text-xs text-ink-500">
          <p className="font-semibold text-ink">
            {detail.market.address || `${detail.market.area}, ${detail.market.city}`}
          </p>
          <p>
            <strong className="text-ink">Rider shops for you; prices are estimates.</strong> {detail.market.name} is a registered physical market, not a single merchant. Unused budget is refunded automatically after reconciliation.
          </p>
          {detail.market.market_days_label && <p>{detail.market.market_days_label}</p>}
        </div>
      )}

      {error ? (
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
        <div className="grid grid-cols-2 gap-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-56 animate-pulse rounded-[22px] bg-[rgb(var(--surface-muted))]" />
          ))}
        </div>
      ) : (
        <>
          <div className="filter-bar" role="tablist" aria-label="Market categories">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={category === cat}
                data-active={category === cat ? "true" : undefined}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="field-box flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5">
            <Search className="h-4 w-4 shrink-0 text-ink-500" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tomatoes, matooke, apples…"
              aria-label="Search market produce guide"
              className="w-full text-sm text-ink outline-none"
            />
          </div>

          {filteredGuides.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-center text-sm text-ink-500">
              No guide items match this filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {filteredGuides.map((g) => {
                const line = basket[g.variant_id];
                const qty = line?.quantity ?? 0;
                const unavailable = g.availability_signal === "unavailable";
                const qualityOptions: string[] = (() => {
                  try {
                    const arr = JSON.parse(g.quality_options_json || "[]");
                    return Array.isArray(arr) ? arr.map(String) : [];
                  } catch {
                    return [];
                  }
                })();

                return (
                  <article
                    key={g.id}
                    data-testid={`market-variant-${g.variant_id}`}
                    className="flex flex-col justify-between gap-3 rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 shadow-[var(--shadow-card)]"
                  >
                    <div className="space-y-2.5">
                      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[rgb(var(--surface-muted))]">
                        {g.image_url ? (
                          <img src={g.image_url} alt={`${g.variant_label} (illustrative)`} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-xs font-semibold text-ink-500">
                            Illustrative produce
                          </div>
                        )}
                        <span className="absolute bottom-2 left-2 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-semibold text-white">
                          Illustrative
                        </span>
                      </div>
                      <div>
                        <p className="text-sm font-bold text-ink">{g.variant_label}</p>
                        <p className="mt-0.5 text-[11px] text-ink-500">
                          {[g.variety, g.size_label, g.color_label, g.ripeness_label].filter(Boolean).join(" · ")}
                        </p>
                        <p className="mt-1 text-xs font-bold text-ink">
                          Est. UGX {g.min_price_ugx.toLocaleString()}–{g.max_price_ugx.toLocaleString()} / {g.unit_label}
                          {g.unit_approximate ? " (approx.)" : ""}
                        </p>
                        <p className="text-[11px] text-ink-500">
                          {g.availability_signal} · Guide updated {String(g.guide_updated_at || "").slice(0, 10)}
                        </p>
                      </div>
                    </div>

                    {line && (
                      <div className="space-y-2 border-t border-[var(--border-faint)] pt-2 text-xs">
                        {qualityOptions.length > 0 && (
                          <label className="block space-y-1">
                            <span className="text-ink-500">Quality preference</span>
                            <select
                              value={line.qualityNote}
                              onChange={(e) => updateLine(g.variant_id, { qualityNote: e.target.value })}
                              className="w-full rounded-xl px-2.5 py-1.5 text-xs"
                            >
                              {qualityOptions.map((opt) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </label>
                        )}
                        <label className="block space-y-1">
                          <span className="text-ink-500">Max price per {g.unit_label} (UGX)</span>
                          <input
                            type="number"
                            min={0}
                            value={line.maxUnitPrice}
                            onChange={(e) => updateLine(g.variant_id, { maxUnitPrice: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                            className="w-full rounded-xl px-2.5 py-1.5 text-xs"
                          />
                        </label>
                        <label className="flex items-center gap-2 text-ink-500">
                          <input
                            type="checkbox"
                            checked={line.allowSubstitution}
                            onChange={(e) => updateLine(g.variant_id, { allowSubstitution: e.target.checked })}
                          />
                          Allow rider substitution if exact variant unavailable
                        </label>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs font-semibold text-ink-500">
                        Step: {g.quantity_step} {g.unit_label}
                      </span>
                      <div className="flex items-center gap-2">
                        {qty > 0 && (
                          <button
                            type="button"
                            onClick={() => adjustItem(g, -1)}
                            aria-label={`Remove ${g.quantity_step} ${g.unit_label} of ${g.variant_label}`}
                            className="grid h-9 w-9 place-items-center rounded-full bg-[rgb(var(--surface-muted))] text-ink"
                          >
                            <Minus className="h-4 w-4" aria-hidden />
                          </button>
                        )}
                        {qty > 0 && (
                          <span className="min-w-[2.5rem] text-center text-xs font-bold text-ink">
                            {qty} {g.unit_label}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={unavailable}
                          onClick={() => adjustItem(g, 1)}
                          aria-label={`Add ${g.quantity_step} ${g.unit_label} of ${g.variant_label}`}
                          className="grid h-9 w-9 place-items-center rounded-full bg-gold text-ink-gold disabled:opacity-40"
                        >
                          <Plus className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {lines.length > 0 && detail && (
            <section className="space-y-3 rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)]">
              <h2 className="text-base font-bold text-ink">Review Market Basket &amp; Budget Cap</h2>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs font-semibold text-ink">
                  <span>Overall approved budget cap (UGX)</span>
                  <input
                    type="number"
                    min={1000}
                    placeholder={String(guideSubtotal)}
                    value={customBudgetUgx}
                    onChange={(e) => {
                      idempotencyKeyRef.current = "";
                      setCustomBudgetUgx(e.target.value);
                    }}
                    className="w-full rounded-xl px-3 py-2 text-sm"
                  />
                </label>
                <label className="block space-y-1 text-xs font-semibold text-ink">
                  <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-gold" aria-hidden /> Delivery area</span>
                  <input
                    value={destinationArea}
                    onChange={(e) => setDestinationArea(e.target.value)}
                    placeholder="e.g. Bugonga, Entebbe"
                    className="w-full rounded-xl px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-xs font-semibold text-ink">
                <span>Delivery landmark / street (optional)</span>
                <input
                  value={destinationAddress}
                  onChange={(e) => setDestinationAddress(e.target.value)}
                  placeholder="House, gate, or landmark"
                  className="w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-ink-500">
                <input type="checkbox" checked={allowOutsideMarket} onChange={(e) => setAllowOutsideMarket(e.target.checked)} />
                Allow rider to source from a nearby verified stall outside {detail.market.name} if unavailable
              </label>

              <div className="space-y-1 rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-ink-500">Approved grocery budget cap</span>
                  <strong className="text-ink">UGX {effectiveBudget.toLocaleString()}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-500">Market shopping fee</span>
                  <strong className="text-ink">{feesKnown && feeEstimate ? `UGX ${feeEstimate.shoppingFee.toLocaleString()}` : "Unavailable"}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-500">Estimated delivery fare</span>
                  <strong className="text-ink">{feesKnown && feeEstimate ? `UGX ${feeEstimate.deliveryFee.toLocaleString()}` : "Unavailable"}</strong>
                </div>
                <div className="flex justify-between border-t border-[var(--border-faint)] pt-1.5 text-sm">
                  <span className="font-bold text-ink">Estimated total hold</span>
                  <strong className="text-ink">{feesKnown && feeEstimate ? `UGX ${(effectiveBudget + feeEstimate.shoppingFee + feeEstimate.deliveryFee).toLocaleString()}` : "Awaiting current fees"}</strong>
                </div>
              </div>

              {!feesKnown && <button type="button" className="text-xs font-bold text-gold underline" onClick={() => setReloadTick((n) => n + 1)}>Refresh fee estimate</button>}
              {submitError && <p role="alert" className="text-xs font-semibold text-red-600">{submitError}</p>}

              <button
                type="button"
                disabled={submitting || !feesKnown || loading}
                onClick={() => void handleCheckout()}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-gold py-3.5 text-sm font-black text-ink-gold disabled:opacity-50"
              >
                <ShoppingBasket className="h-4 w-4" aria-hidden />
                {submitting ? "Creating Market order…" : `Continue to Checkout · ${lines.length} item${lines.length === 1 ? "" : "s"}`}
              </button>
              <p className="text-center text-[11px] text-ink-500">
                Need a different market?{" "}
                <Link href="/groceries/markets" className="font-bold text-gold underline">Switch market</Link>
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
