"use client";

import { useEffect, useState } from "react";
import type { WholesaleLot } from "@peebee/shared";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";
const CATEGORIES = ["all", "produce", "matooke", "grains", "flour", "cooking_oil", "dairy", "dry_goods"] as const;

export default function CustomerWholesalePage() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [lots, setLots] = useState<WholesaleLot[]>([]);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        if (category !== "all") params.set("category", category);
        const res = await fetch(`${API_BASE}/v1/wholesale/lots?${params.toString()}`);
        if (!res.ok) return;
        const data = await res.json();
        setEnabled(Boolean(data.enabled));
        setLots(data.lots ?? []);
      } catch {
        /* ignore */
      }
    })();
  }, [query, category]);

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 pb-28 pt-4">
      <h1 className="page-title">Wholesale</h1>

      <div className="field-box">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search bulk lots, produce, grains..."
          className="w-full bg-transparent text-sm outline-none"
        />
      </div>

      <div className="filter-bar flex gap-2 overflow-x-auto pb-1">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold capitalize ${
              category === cat ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-700"
            }`}
          >
            {cat.replace("_", " ")}
          </button>
        ))}
      </div>

      {!enabled ? (
        <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-neutral-500">
          Wholesale is currently unavailable.
        </div>
      ) : lots.length === 0 ? (
        <div className="rounded-2xl border p-6 text-center text-sm text-neutral-500">
          No wholesale lots found.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {lots.map((lot) => (
            <article key={lot.id} className="rounded-2xl border bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-sm font-semibold">{lot.title}</h2>
                {lot.poolEligible && (
                  <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-700">
                    Pool
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-neutral-500">{lot.district} · MOQ {lot.moqQty}</p>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-base font-bold">UGX {lot.effectiveUnitPriceUgx.toLocaleString()}</span>
                <span className="text-xs text-neutral-500">~{lot.impliedRateUgx.toLocaleString()}/{lot.impliedRateUnit}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
