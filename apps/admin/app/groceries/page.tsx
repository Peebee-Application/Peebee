"use client";

import { useEffect, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://api.peebee.online";

type GrocerySettings = {
  supermarketsEnabled: boolean;
  shopsEnabled: boolean;
  marketEnabled: boolean;
  smallSellerOnboardingEnabled: boolean;
  confirmAvailabilityEnabled: boolean;
  confirmAvailabilityMinutes: number;
  stockReservationMinutes: number;
  cashReimbursementEnabled: boolean;
  cashReimbursementCapUgx: number;
  shortfallTimeoutMinutes: number;
  directoryRadiusKm?: number;
  marketStagePriorityEnabled?: boolean;
  discoveryUnclaimedVisible?: boolean;
};

type DiscoveryRow = {
  id: string;
  entity_type: string;
  name: string;
  branch_label: string | null;
  area: string;
  city: string;
  address: string | null;
  status: string;
  source_name: string;
  source_date: string;
  provenance_note: string | null;
};

type DisputeRow = {
  id: string;
  order_id: string;
  raised_by_name: string | null;
  raised_by_role: string;
  reason: string;
  is_perishable: number;
  claimed_amount_ugx: number;
  status: string;
  notes: string | null;
  created_at: string;
};

export default function AdminGroceriesPage() {
  const [settings, setSettings] = useState<GrocerySettings | null>(null);
  const [metrics, setMetrics] = useState<Record<string, number>>({});
  const [disputes, setDisputes] = useState<DisputeRow[]>([]);
  const [discovery, setDiscovery] = useState<DiscoveryRow[]>([]);
  const [marketName, setMarketName] = useState("");
  const [marketArea, setMarketArea] = useState("");
  const [marketLat, setMarketLat] = useState("0.0564");
  const [marketLng, setMarketLng] = useState("32.4637");
  const [shoppingFee, setShoppingFee] = useState("3000");
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");

  function authHeaders(): Record<string, string> {
    const token = typeof window !== "undefined" ? localStorage.getItem("peebee_admin_token") || localStorage.getItem("peebee_token") : null;
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  async function load() {
    setError("");
    try {
      const [ovRes, dspRes, discRes] = await Promise.all([
        fetch(`${API_BASE}/v1/admin/groceries/overview`, { headers: authHeaders() }),
        fetch(`${API_BASE}/v1/admin/groceries/disputes`, { headers: authHeaders() }),
        fetch(`${API_BASE}/v1/admin/groceries/discovery`, { headers: authHeaders() }),
      ]);
      if (ovRes.ok) {
        const ov = await ovRes.json();
        setSettings(ov.settings);
        setMetrics(ov.metrics || {});
      }
      if (dspRes.ok) {
        const dsp = await dspRes.json();
        setDisputes(dsp.groceryDisputes || []);
      }
      if (discRes.ok) {
        const disc = await discRes.json();
        setDiscovery(disc.listings || []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load Groceries workspace");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function saveSettings(patch: Partial<GrocerySettings>) {
    setStatusMsg("");
    setError("");
    const res = await fetch(`${API_BASE}/v1/admin/groceries/settings`, {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message || data.error || "Failed to update settings");
      return;
    }
    setSettings(data.settings);
    setStatusMsg("Grocery mode settings updated.");
  }

  async function registerMarket(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg("");
    setError("");
    const res = await fetch(`${API_BASE}/v1/admin/groceries/markets`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        name: marketName,
        area: marketArea,
        lat: Number(marketLat),
        lng: Number(marketLng),
        defaultShoppingFee: Number(shoppingFee) || 3000,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message || data.error || "Failed to register market");
      return;
    }
    setMarketName("");
    setMarketArea("");
    setStatusMsg(`Registered market: ${data.market?.name}`);
    await load();
  }

  async function resolveDispute(id: string, status: "resolved_refund" | "resolved_merchant" | "dismissed", refundAmountUgx = 0) {
    setStatusMsg("");
    setError("");
    const res = await fetch(`${API_BASE}/v1/admin/groceries/disputes/${id}/resolve`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        status,
        resolutionNote: `Admin resolved as ${status}`,
        refundAmountUgx,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message || data.error || "Failed to resolve dispute");
      return;
    }
    setStatusMsg(`Dispute ${id} resolved (${status}).`);
    await load();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <header>
        <h1 className="text-2xl font-black text-ink">Groceries Workspace (Supermarkets · Shops · Market)</h1>
        <p className="text-sm text-ink-500">One Grocery domain with three independently controlled modes, physical market registration, and item-level dispute review.</p>
      </header>

      {error && <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
      {statusMsg && <p className="rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-700">{statusMsg}</p>}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Supermarkets", metrics.supermarketsCount ?? 0],
          ["Grocery Shops", metrics.groceryShopsCount ?? 0],
          ["Markets", metrics.marketsCount ?? 0],
          ["Market Orders", metrics.marketOrdersCount ?? 0],
          ["Declined Orders", metrics.declinedStoreOrders ?? 0],
          ["Open Disputes", metrics.openDisputes ?? 0],
        ].map(([label, val]) => (
          <div key={String(label)} className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
            <p className="text-xs font-semibold text-ink-500">{label}</p>
            <p className="mt-1 text-2xl font-black text-ink">{val}</p>
          </div>
        ))}
      </section>

      {settings && (
        <section className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5">
          <h2 className="text-lg font-bold text-ink">Mode Visibility &amp; Operational Policies</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["supermarketsEnabled", "Supermarkets mode"],
                ["shopsEnabled", "Independent Grocery Shops mode"],
                ["marketEnabled", "Market mode (List Orders extension)"],
                ["smallSellerOnboardingEnabled", "Inclusive small-seller / stall onboarding"],
                ["confirmAvailabilityEnabled", "Confirm-availability shop mode"],
                ["marketStagePriorityEnabled", "Market-stage rider dispatch priority"],
                ["discoveryUnclaimedVisible", "Show unclaimed Entebbe discovery listings"],
                ["cashReimbursementEnabled", "Optional capped cash reimbursement (Market)"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center justify-between rounded-xl bg-[rgb(var(--surface-muted))] px-4 py-3 text-sm font-semibold text-ink">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(settings[key])}
                  onChange={(e) => void saveSettings({ [key]: e.target.checked })}
                />
              </label>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5">
        <h2 className="text-lg font-bold text-ink">Register Physical Market</h2>
        <form onSubmit={registerMarket} className="grid gap-3 sm:grid-cols-5">
          <input required value={marketName} onChange={(e) => setMarketName(e.target.value)} placeholder="Market name (e.g. Nakasero Market)" className="rounded-xl px-3 py-2 text-sm sm:col-span-2" />
          <input required value={marketArea} onChange={(e) => setMarketArea(e.target.value)} placeholder="Area" className="rounded-xl px-3 py-2 text-sm" />
          <input required value={shoppingFee} onChange={(e) => setShoppingFee(e.target.value)} placeholder="Shopping fee UGX" className="rounded-xl px-3 py-2 text-sm" />
          <button type="submit" className="rounded-xl bg-gold px-4 py-2 text-sm font-black text-ink-gold">Register Market</button>
          <input required value={marketLat} onChange={(e) => setMarketLat(e.target.value)} placeholder="Lat" className="rounded-xl px-3 py-2 text-sm" />
          <input required value={marketLng} onChange={(e) => setMarketLng(e.target.value)} placeholder="Lng" className="rounded-xl px-3 py-2 text-sm" />
        </form>
      </section>

      <section className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5">
        <h2 className="text-lg font-bold text-ink">Entebbe Public Discovery Listings ({discovery.length})</h2>
        <p className="text-xs text-ink-500">Unclaimed candidates are discovery-only and cannot accept orders until onboarded and linked to a verified store.</p>
        <div className="space-y-2">
          {discovery.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[rgb(var(--surface-muted))] px-3.5 py-2.5 text-xs">
              <div>
                <p className="font-bold text-ink">{item.name} · <span className="uppercase text-ink-500">{item.entity_type}</span></p>
                <p className="text-ink-500">{item.address || item.area} · {item.source_name} ({item.source_date}) · Status: <strong>{item.status}</strong></p>
              </div>
              <div className="flex gap-1.5">
                {item.status !== "unclaimed" && (
                  <button type="button" onClick={async () => { await fetch(`${API_BASE}/v1/admin/groceries/discovery/${item.id}`, { method: "PATCH", headers: authHeaders(), body: JSON.stringify({ status: "unclaimed" }) }); await load(); }} className="rounded-lg border border-[var(--border-faint)] px-2.5 py-1 font-bold text-ink">
                    Publish Unclaimed
                  </button>
                )}
                {item.status !== "disabled" && (
                  <button type="button" onClick={async () => { await fetch(`${API_BASE}/v1/admin/groceries/discovery/${item.id}`, { method: "PATCH", headers: authHeaders(), body: JSON.stringify({ status: "disabled" }) }); await load(); }} className="rounded-lg border border-[var(--border-faint)] px-2.5 py-1 font-bold text-ink-500">
                    Disable
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5">
        <h2 className="text-lg font-bold text-ink">Grocery &amp; Market Dispute Queue</h2>
        {disputes.length === 0 ? (
          <p className="text-sm text-ink-500">No open grocery or market disputes.</p>
        ) : (
          <div className="space-y-2.5">
            {disputes.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[rgb(var(--surface-muted))] p-3.5 text-sm">
                <div>
                  <p className="font-bold text-ink">
                    {d.reason.replaceAll("_", " ")} · Order {d.order_id} · {d.is_perishable ? "Perishable (no restock)" : "Durable"}
                  </p>
                  <p className="text-xs text-ink-500">
                    Raised by {d.raised_by_name || d.raised_by_role} · Claimed UGX {Number(d.claimed_amount_ugx || 0).toLocaleString()} · Status: <strong>{d.status}</strong>
                  </p>
                  {d.notes && <p className="mt-1 text-xs text-ink">{d.notes}</p>}
                </div>
                {["open", "under_review"].includes(d.status) && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void resolveDispute(d.id, "resolved_refund", Number(d.claimed_amount_ugx || 0))} className="rounded-lg bg-gold px-3 py-1.5 text-xs font-black text-ink-gold">
                      Approve Refund
                    </button>
                    <button type="button" onClick={() => void resolveDispute(d.id, "resolved_merchant", 0)} className="rounded-lg border border-[var(--border-faint)] px-3 py-1.5 text-xs font-bold text-ink">
                      Side with Merchant
                    </button>
                    <button type="button" onClick={() => void resolveDispute(d.id, "dismissed", 0)} className="rounded-lg border border-[var(--border-faint)] px-3 py-1.5 text-xs font-bold text-ink-500">
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
