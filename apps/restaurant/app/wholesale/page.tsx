"use client";

import { useEffect, useState } from "react";
import type { WholesaleLot } from "@peebee/shared";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

export default function RestaurantWholesalePage() {
  const [lots, setLots] = useState<WholesaleLot[]>([]);
  const [staplesOnly, setStaplesOnly] = useState(true);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const qs = staplesOnly ? "?staples=1" : "";
        const res = await fetch(`${API_BASE}/v1/wholesale/lots${qs}`, { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json();
        setEnabled(Boolean(data.enabled));
        setLots(data.lots ?? []);
      } catch {
        /* ignore */
      }
    })();
  }, [staplesOnly]);

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4 pb-24">
      <header className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">Wholesale Supply</h1>
          <p className="text-xs text-neutral-500">Kitchen staples, Harvest Rescue deals, and one-tap bulk reorder.</p>
        </div>
        <button
          type="button"
          onClick={() => setStaplesOnly((v) => !v)}
          className="rounded-full border px-3 py-1 text-xs font-semibold"
        >
          {staplesOnly ? "Showing Staples" : "Showing All"}
        </button>
      </header>

      {!enabled ? (
        <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-neutral-500">
          Wholesale Supply is not enabled yet.
        </div>
      ) : lots.length === 0 ? (
        <div className="rounded-2xl border p-6 text-center text-sm text-neutral-500">
          No matching supply lots available right now.
        </div>
      ) : (
        <div className="space-y-3">
          {lots.map((lot) => (
            <div key={lot.id} className="flex items-center justify-between gap-3 rounded-2xl border bg-white p-4">
              <div>
                <div className="font-semibold">{lot.title}</div>
                <div className="text-xs text-neutral-500">
                  {lot.district} · MOQ {lot.moqQty} · UGX {lot.effectiveUnitPriceUgx.toLocaleString()} (~UGX {lot.impliedRateUgx.toLocaleString()}/{lot.impliedRateUnit})
                </div>
                {(lot.freshnessTier === "harvest_rescue" || lot.freshnessTier === "clearance") && (
                  <span className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    Harvest Rescue -{lot.rescueDiscountPct}%
                  </span>
                )}
              </div>
              <button type="button" className="rounded-xl bg-neutral-900 px-3 py-2 text-xs font-semibold text-white">
                Reorder
              </button>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
