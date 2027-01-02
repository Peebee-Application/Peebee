"use client";

import { useEffect, useState } from "react";
import type { WholesaleLot } from "@peebee/shared";
import { WholesaleLotCard } from "../components/WholesaleLotCard";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

type TabId = "browse" | "supplier" | "orders" | "pools" | "earnings";

export default function ProviderWholesalePage() {
  const [tab, setTab] = useState<TabId>("browse");
  const [lots, setLots] = useState<WholesaleLot[]>([]);
  const [orders, setOrders] = useState<Record<string, unknown>[]>([]);
  const [pools, setPools] = useState<Record<string, unknown>[]>([]);
  const [enabled, setEnabled] = useState<boolean>(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(`${API_BASE}/v1/wholesale/lots`, { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          setEnabled(Boolean(data.enabled));
          setLots(data.lots ?? []);
        }
        const [ordRes, poolRes] = await Promise.all([
          fetch(`${API_BASE}/v1/wholesale/orders`, { credentials: "include" }),
          fetch(`${API_BASE}/v1/wholesale/pools`, { credentials: "include" }),
        ]);
        if (ordRes.ok) setOrders((await ordRes.json()).orders ?? []);
        if (poolRes.ok) setPools((await poolRes.json()).pools ?? []);
      } catch {
        /* ignore */
      }
    })();
  }, []);

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">Wholesale</h1>
          <p className="text-xs text-neutral-500">Bulk lots, Supplier Hub, Orders, Pools, and Earnings.</p>
        </div>
      </header>

      <nav className="flex gap-2 overflow-x-auto pb-1">
        {(["browse", "supplier", "orders", "pools", "earnings"] as TabId[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-semibold capitalize ${
              tab === t ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-700"
            }`}
          >
            {t === "supplier" ? "Supplier Hub" : t === "browse" ? "Browse Lots" : t}
          </button>
        ))}
      </nav>

      {!enabled ? (
        <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-neutral-500">
          Wholesale Marketplace is currently turned off in Admin.
        </div>
      ) : tab === "browse" ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {lots.length === 0 ? (
            <p className="text-sm text-neutral-500">No active wholesale lots yet.</p>
          ) : (
            lots.map((lot) => <WholesaleLotCard key={lot.id} lot={lot} />)
          )}
        </div>
      ) : tab === "orders" ? (
        <div className="space-y-2">
          {orders.length === 0 ? (
            <p className="text-sm text-neutral-500">No wholesale orders yet.</p>
          ) : (
            orders.map((o) => (
              <div key={String(o.id)} className="rounded-xl border p-3 text-sm">
                <div className="font-semibold">Order {String(o.id)}</div>
                <div className="text-xs text-neutral-500">
                  {String(o.qty)} {String(o.unit)} · UGX {Number(o.total_ugx ?? 0).toLocaleString()} · {String(o.status)}
                </div>
              </div>
            ))
          )}
        </div>
      ) : tab === "pools" ? (
        <div className="space-y-2">
          {pools.length === 0 ? (
            <p className="text-sm text-neutral-500">No open group MOQ pools right now.</p>
          ) : (
            pools.map((p) => (
              <div key={String(p.id)} className="rounded-xl border p-3 text-sm">
                <div className="font-semibold">Lot {String(p.lotId)}</div>
                <div className="text-xs text-neutral-500">
                  {String(p.pledgedQty)} / {String(p.targetQty)} units pledged ({String(p.fillPct)}%) · {String(p.status)}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="rounded-2xl border p-5 text-sm text-neutral-600">
          {tab === "supplier"
            ? "Manage your wholesale supplier profile, lots, USSD/voice drafts, and quality certifications."
            : "Wholesale payouts and relay leg settlements appear here after handover PIN confirmation."}
        </div>
      )}
    </main>
  );
}
