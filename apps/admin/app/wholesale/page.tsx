"use client";

import { useEffect, useState } from "react";
import { DEFAULT_WHOLESALE_SETTINGS, type WholesaleBusCorridor, type WholesaleCategoryRule, type WholesaleSettingsDto } from "@peebee/shared";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

type TabId = "settings" | "rules" | "suppliers" | "pools" | "corridors";

export default function AdminWholesalePage() {
  const [tab, setTab] = useState<TabId>("settings");
  const [settings, setSettings] = useState<WholesaleSettingsDto>(DEFAULT_WHOLESALE_SETTINGS);
  const [categories, setCategories] = useState<WholesaleCategoryRule[]>([]);
  const [suppliers, setSuppliers] = useState<Record<string, unknown>[]>([]);
  const [certs, setCerts] = useState<Record<string, unknown>[]>([]);
  const [pools, setPools] = useState<Record<string, unknown>[]>([]);
  const [drafts, setDrafts] = useState<Record<string, unknown>[]>([]);
  const [corridors, setCorridors] = useState<WholesaleBusCorridor[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function loadOverview() {
    try {
      const res = await fetch(`${API_BASE}/v1/wholesale/admin/overview`, { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.settings) setSettings(data.settings);
      setCategories(data.categories ?? []);
      setSuppliers(data.suppliers ?? []);
      setCerts(data.certs ?? []);
      setPools(data.pools ?? []);
      setDrafts(data.drafts ?? []);
      setCorridors(data.corridors ?? []);
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  async function saveSettings(patch: Partial<WholesaleSettingsDto>) {
    setStatusMsg("Saving...");
    const res = await fetch(`${API_BASE}/v1/wholesale/admin/settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.settings) setSettings(data.settings);
      setStatusMsg("Saved");
    } else {
      setStatusMsg("Failed to save");
    }
  }

  async function updateSupplier(id: string, patch: { status?: string; qualityVerified?: boolean }) {
    const res = await fetch(`${API_BASE}/v1/wholesale/admin/suppliers/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(patch),
    });
    if (res.ok) void loadOverview();
  }

  async function reviewCert(id: string, status: "approved" | "rejected") {
    const res = await fetch(`${API_BASE}/v1/wholesale/admin/certs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ status }),
    });
    if (res.ok) void loadOverview();
  }

  async function refundPool(id: string) {
    const res = await fetch(`${API_BASE}/v1/wholesale/admin/pools/${id}/refund`, {
      method: "POST",
      credentials: "include",
    });
    if (res.ok) void loadOverview();
  }

  const toggleRows: { key: keyof WholesaleSettingsDto; phase: string; label: string; desc: string }[] = [
    { key: "enabled", phase: "Phase 1", label: "Wholesale enabled (buy.wholesale)", desc: "Master live switch for the wholesale marketplace." },
    { key: "featuredOnBuy", phase: "Phase 1", label: "Feature on customer Buy nav", desc: "Pin Wholesale inside the customer Buy cluster." },
    { key: "rescuePushEnabled", phase: "Phase 2", label: "Harvest Rescue push alerts", desc: "Notify nearby food venues of discounted rescue lots." },
    { key: "poolingEnabled", phase: "Phase 2", label: "Pooled Group MOQs", desc: "Allow multiple buyers to pool pledges on eligible lots." },
    { key: "ussdVoicePostingEnabled", phase: "Phase 2", label: "USSD & voice lot posting", desc: "Accept supplier lot drafts via USSD or voice notes." },
    { key: "intercityBusRelayEnabled", phase: "Phase 3", label: "Intercity bus relay corridors", desc: "Enable regional bus freight corridors for wholesale orders." },
    { key: "relayPerLegSettlementEnabled", phase: "Phase 3", label: "Per-leg relay settlement", desc: "Release relay escrow per handoff when relay_release_per_leg is ON." },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Wholesale Marketplace</h1>
          <p className="text-sm text-neutral-500">Manage Phases 1, 2 &amp; 3 settings, category MOQs, quality certs, pools, and bus relay corridors.</p>
        </div>
        {statusMsg && <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-medium">{statusMsg}</span>}
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-2">
        {(["settings", "rules", "suppliers", "pools", "corridors"] as TabId[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium capitalize ${
              tab === t ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-700"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "settings" && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            {toggleRows.map((row) => (
              <label key={row.key} className="flex items-start justify-between gap-4 rounded-xl border p-4">
                <div>
                  <span className="mb-1 inline-block rounded bg-neutral-100 px-2 py-0.5 text-[11px] font-semibold">{row.phase}</span>
                  <div className="font-medium">{row.label}</div>
                  <div className="text-xs text-neutral-500">{row.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settings[row.key])}
                  onChange={(e) => {
                    const next = { ...settings, [row.key]: e.target.checked };
                    setSettings(next);
                    void saveSettings({ [row.key]: e.target.checked });
                  }}
                  className="mt-1 h-4 w-4"
                />
              </label>
            ))}
          </div>
          <div className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs">
              <span className="font-medium">Buy nav priority</span>
              <input
                type="number"
                value={settings.buyNavPriority}
                onChange={(e) => setSettings({ ...settings, buyNavPriority: Number(e.target.value) })}
                onBlur={() => void saveSettings({ buyNavPriority: settings.buyNavPriority })}
                className="mt-1 w-full rounded border px-2 py-1"
              />
            </label>
            <label className="text-xs">
              <span className="font-medium">Variance tolerance %</span>
              <input
                type="number"
                step="0.5"
                value={settings.acceptableVariancePct}
                onChange={(e) => setSettings({ ...settings, acceptableVariancePct: Number(e.target.value) })}
                onBlur={() => void saveSettings({ acceptableVariancePct: settings.acceptableVariancePct })}
                className="mt-1 w-full rounded border px-2 py-1"
              />
            </label>
            <label className="text-xs">
              <span className="font-medium">Relay dwell hours</span>
              <input
                type="number"
                step="0.5"
                value={settings.relayDwellHours}
                onChange={(e) => setSettings({ ...settings, relayDwellHours: Number(e.target.value) })}
                onBlur={() => void saveSettings({ relayDwellHours: settings.relayDwellHours })}
                className="mt-1 w-full rounded border px-2 py-1"
              />
            </label>
            <label className="text-xs">
              <span className="font-medium">Commission %</span>
              <input
                type="number"
                step="0.5"
                value={settings.defaultCommissionPct}
                onChange={(e) => setSettings({ ...settings, defaultCommissionPct: Number(e.target.value) })}
                onBlur={() => void saveSettings({ defaultCommissionPct: settings.defaultCommissionPct })}
                className="mt-1 w-full rounded border px-2 py-1"
              />
            </label>
            <label className="text-xs">
              <span className="font-medium">Cert renewal alert (days)</span>
              <input
                type="number"
                value={settings.certRenewalAlertDays}
                onChange={(e) => setSettings({ ...settings, certRenewalAlertDays: Number(e.target.value) })}
                onBlur={() => void saveSettings({ certRenewalAlertDays: settings.certRenewalAlertDays })}
                className="mt-1 w-full rounded border px-2 py-1"
              />
            </label>
            <label className="text-xs">
              <span className="font-medium">Rescue push radius (km)</span>
              <input
                type="number"
                value={settings.rescuePushRadiusKm}
                onChange={(e) => setSettings({ ...settings, rescuePushRadiusKm: Number(e.target.value) })}
                onBlur={() => void saveSettings({ rescuePushRadiusKm: settings.rescuePushRadiusKm })}
                className="mt-1 w-full rounded border px-2 py-1"
              />
            </label>
            <label className="text-xs">
              <span className="font-medium">Pool window (hours)</span>
              <input
                type="number"
                value={settings.poolWindowHours}
                onChange={(e) => setSettings({ ...settings, poolWindowHours: Number(e.target.value) })}
                onBlur={() => void saveSettings({ poolWindowHours: settings.poolWindowHours })}
                className="mt-1 w-full rounded border px-2 py-1"
              />
            </label>
            <label className="text-xs">
              <span className="font-medium">Bus default dwell (hours)</span>
              <input
                type="number"
                step="0.5"
                value={settings.busDefaultDwellHours}
                onChange={(e) => setSettings({ ...settings, busDefaultDwellHours: Number(e.target.value) })}
                onBlur={() => void saveSettings({ busDefaultDwellHours: settings.busDefaultDwellHours })}
                className="mt-1 w-full rounded border px-2 py-1"
              />
            </label>
          </div>
        </div>
      )}

      {tab === "rules" && (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="bg-neutral-50 text-xs uppercase text-neutral-500">
              <tr>
                <th className="p-3">Category</th>
                <th className="p-3">Default Unit</th>
                <th className="p-3">MOQ</th>
                <th className="p-3">Min Value (UGX)</th>
                <th className="p-3">Perishability</th>
                <th className="p-3">Relay</th>
              </tr>
            </thead>
            <tbody>
              {categories.length === 0 ? (
                <tr><td colSpan={6} className="p-4 text-center text-neutral-500">No category rules loaded yet.</td></tr>
              ) : categories.map((c) => (
                <tr key={c.id} className="border-t">
                  <td className="p-3 font-medium">{c.label}</td>
                  <td className="p-3">{c.defaultUnit}</td>
                  <td className="p-3">{c.minOrderQty}</td>
                  <td className="p-3">{c.minOrderValueUgx.toLocaleString()}</td>
                  <td className="p-3">{c.perishability}</td>
                  <td className="p-3">{c.allowRelay ? "Allowed" : "Blocked"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "suppliers" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-2 rounded-xl border p-4">
            <h2 className="font-semibold">Suppliers ({suppliers.length})</h2>
            {suppliers.map((s) => (
              <div key={String(s.id)} className="flex items-center justify-between border-t py-2 text-sm">
                <div>
                  <div className="font-medium">{String(s.business_name)}</div>
                  <div className="text-xs text-neutral-500">{String(s.supplier_type)} · {String(s.district)} · {String(s.status)}</div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => void updateSupplier(String(s.id), { status: "approved", qualityVerified: true })} className="rounded bg-emerald-600 px-2 py-1 text-xs text-white">Approve</button>
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-2 rounded-xl border p-4">
            <h2 className="font-semibold">Quality Certifications ({certs.length})</h2>
            {certs.map((c) => (
              <div key={String(c.id)} className="flex items-center justify-between border-t py-2 text-sm">
                <div>
                  <div className="font-medium">{String(c.cert_type)}</div>
                  <div className="text-xs text-neutral-500">Status: {String(c.status)} · Expires: {String(c.expires_at ?? "—")}</div>
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={() => void reviewCert(String(c.id), "approved")} className="rounded bg-emerald-600 px-2 py-1 text-xs text-white">Approve</button>
                  <button type="button" onClick={() => void reviewCert(String(c.id), "rejected")} className="rounded bg-rose-600 px-2 py-1 text-xs text-white">Reject</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "pools" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-2 rounded-xl border p-4">
            <h2 className="font-semibold">Pooled Group MOQs ({pools.length})</h2>
            {pools.map((p) => (
              <div key={String(p.id)} className="flex items-center justify-between border-t py-2 text-sm">
                <div>
                  <div className="font-medium">Lot {String(p.lotId)}</div>
                  <div className="text-xs text-neutral-500">{String(p.pledgedQty)}/{String(p.targetQty)} ({String(p.fillPct)}%) · {String(p.status)}</div>
                </div>
                {String(p.status) === "open" && (
                  <button type="button" onClick={() => void refundPool(String(p.id))} className="rounded bg-amber-600 px-2 py-1 text-xs text-white">Refund</button>
                )}
              </div>
            ))}
          </div>
          <div className="space-y-2 rounded-xl border p-4">
            <h2 className="font-semibold">USSD / Voice Lot Drafts ({drafts.length})</h2>
            {drafts.map((d) => (
              <div key={String(d.id)} className="border-t py-2 text-xs">
                <div className="font-medium">{String(d.channel).toUpperCase()} · {String(d.status)}</div>
                <div className="text-neutral-500">{String(d.raw_text ?? d.voice_note_key ?? "")}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "corridors" && (
        <div className="rounded-xl border p-4">
          <h2 className="mb-3 font-semibold">Intercity Regional Bus Corridors ({corridors.length})</h2>
          {corridors.length === 0 ? (
            <p className="text-sm text-neutral-500">No corridors configured yet.</p>
          ) : (
            <div className="space-y-2">
              {corridors.map((cor) => (
                <div key={cor.id} className="flex items-center justify-between border-t py-2 text-sm">
                  <div>
                    <div className="font-medium">{cor.name} ({cor.code})</div>
                    <div className="text-xs text-neutral-500">{cor.operatorName} · {cor.distanceKm} km · {cor.dwellHours}h dwell · max {cor.maxPayloadKg} kg</div>
                  </div>
                  <div className="text-xs font-medium">{cor.active ? "Active" : "Paused"}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
