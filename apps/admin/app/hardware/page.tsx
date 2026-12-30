"use client";

import { useEffect, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://api.peebee.online";

type HeroSource = "bestsellers" | "recently_bought" | "featured" | "on_sale" | "random";
type BuyVerticalType = "groceries" | "shops" | "hardware";

type CardConfig = {
  enabled: boolean;
  label: string;
  imageUrl: string;
};

type HardwareSettings = {
  enabled: boolean;
  cards: {
    building: CardConfig;
    tools: CardConfig;
    garden: CardConfig;
  };
  directoryRadiusKm: number;
  heroSources: {
    home: HeroSource;
    groceries: HeroSource;
    hardware: HeroSource;
  };
  bestsellersWindowDays: number;
  bestsellersTypeOrder: BuyVerticalType[];
};

type CategoryRow = {
  id: string;
  slug: string;
  label: string;
  imageUrl: string | null;
  sortOrder: number;
  active: boolean;
};

type StoreRow = {
  id: string;
  name: string;
  address: string | null;
  approval_status: string;
  deliveryVehicleTypes: string[];
  subcategories: string[];
  bulkyHandling: boolean;
  yard_address: string | null;
};

const HERO_OPTIONS: Array<{ value: HeroSource; label: string }> = [
  { value: "bestsellers", label: "Bestsellers" },
  { value: "recently_bought", label: "Recently bought" },
  { value: "featured", label: "Featured" },
  { value: "on_sale", label: "On sale" },
  { value: "random", label: "Random" },
];

export default function AdminHardwarePage() {
  const [settings, setSettings] = useState<HardwareSettings | null>(null);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [stores, setStores] = useState<StoreRow[]>([]);
  const [metrics, setMetrics] = useState<Record<string, number>>({});
  const [typeOrderInput, setTypeOrderInput] = useState("groceries,shops,hardware");
  const [newSlug, setNewSlug] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newImage, setNewImage] = useState("");
  const [newSort, setNewSort] = useState("80");
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");

  function authHeaders(): Record<string, string> {
    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("peebee_admin_token") || localStorage.getItem("peebee_token")
        : null;
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  async function load() {
    setError("");
    try {
      const res = await fetch(`${API_BASE}/v1/admin/hardware/overview`, { headers: authHeaders() });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.message || body.error || "Failed to load Hardware overview.");
        return;
      }
      const data = await res.json();
      setSettings(data.settings);
      setCategories(data.categories || []);
      setStores(data.stores || []);
      setMetrics(data.metrics || {});
      if (Array.isArray(data.settings?.bestsellersTypeOrder)) {
        setTypeOrderInput(data.settings.bestsellersTypeOrder.join(","));
      }
    } catch {
      setError("Network error while loading Hardware overview.");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function saveSettings(patch: Record<string, unknown>) {
    setError("");
    setStatusMsg("");
    const res = await fetch(`${API_BASE}/v1/admin/hardware/settings`, {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.message || data.error || "Failed to update settings.");
      return;
    }
    setSettings(data.settings);
    if (Array.isArray(data.settings?.bestsellersTypeOrder)) {
      setTypeOrderInput(data.settings.bestsellersTypeOrder.join(","));
    }
    setStatusMsg("Settings saved.");
  }

  async function createCategory(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setStatusMsg("");
    const res = await fetch(`${API_BASE}/v1/admin/hardware/categories`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        slug: newSlug.trim().toLowerCase(),
        label: newLabel.trim(),
        imageUrl: newImage.trim() || null,
        sortOrder: Number(newSort) || 0,
        active: true,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.message || data.error || "Failed to create category.");
      return;
    }
    setNewSlug("");
    setNewLabel("");
    setNewImage("");
    setStatusMsg("Category added.");
    await load();
  }

  async function toggleCategory(cat: CategoryRow) {
    await fetch(`${API_BASE}/v1/admin/hardware/categories/${cat.id}`, {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify({ active: !cat.active }),
    });
    await load();
  }

  async function deleteCategory(id: string) {
    await fetch(`${API_BASE}/v1/admin/hardware/categories/${id}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
    await load();
  }

  async function updateApproval(storeId: string, status: "approved" | "rejected" | "revoked") {
    const res = await fetch(`${API_BASE}/v1/admin/hardware/stores/${storeId}/approval`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      setError("Failed to update store approval.");
      return;
    }
    setStatusMsg(`Store marked ${status}.`);
    await load();
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Hardware vertical</h1>
          <p className="text-sm opacity-75">
            Manage top photo cards, categories, hero sources, bestsellers window, and store approvals.
          </p>
        </div>
        <div className="flex gap-3 text-sm">
          <span>Stores: <strong>{metrics.storesTotal ?? 0}</strong></span>
          <span>Approved: <strong>{metrics.storesApproved ?? 0}</strong></span>
          <span>Pending: <strong>{metrics.storesPending ?? 0}</strong></span>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
      {statusMsg && <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{statusMsg}</div>}

      {settings && (
        <section className="space-y-4 rounded-xl border border-black/10 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Module & Top Cards</h2>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => void saveSettings({ enabled: e.target.checked })}
              />
              Hardware enabled
            </label>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {(["building", "tools", "garden"] as const).map((key) => {
              const card = settings.cards[key];
              const cap = key[0]!.toUpperCase() + key.slice(1);
              return (
                <div key={key} className="space-y-2 rounded-lg border border-black/10 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{cap} card</span>
                    <input
                      type="checkbox"
                      checked={card.enabled}
                      onChange={(e) => void saveSettings({ [`card${cap}Enabled`]: e.target.checked })}
                    />
                  </div>
                  <input
                    className="w-full rounded border border-black/15 px-2 py-1 text-sm"
                    defaultValue={card.label}
                    onBlur={(e) => {
                      if (e.target.value.trim() && e.target.value !== card.label) {
                        void saveSettings({ [`card${cap}Label`]: e.target.value.trim() });
                      }
                    }}
                    placeholder="Card label"
                  />
                  <input
                    className="w-full rounded border border-black/15 px-2 py-1 text-sm"
                    defaultValue={card.imageUrl}
                    onBlur={(e) => {
                      if (e.target.value.trim() && e.target.value !== card.imageUrl) {
                        void saveSettings({ [`card${cap}Image`]: e.target.value.trim() });
                      }
                    }}
                    placeholder="Image URL"
                  />
                </div>
              );
            })}
          </div>

          <div className="grid gap-4 md:grid-cols-4">
            <label className="space-y-1 text-sm">
              <span className="font-medium">Directory radius (km)</span>
              <input
                type="number"
                min={1}
                max={200}
                defaultValue={settings.directoryRadiusKm}
                onBlur={(e) => void saveSettings({ directoryRadiusKm: Number(e.target.value) || 25 })}
                className="w-full rounded border border-black/15 px-2 py-1"
              />
            </label>
            {(["home", "groceries", "hardware"] as const).map((surface) => {
              const key = surface === "home" ? "heroSourceHome" : surface === "groceries" ? "heroSourceGroceries" : "heroSourceHardware";
              return (
                <label key={surface} className="space-y-1 text-sm">
                  <span className="font-medium">Hero source ({surface})</span>
                  <select
                    value={settings.heroSources[surface]}
                    onChange={(e) => void saveSettings({ [key]: e.target.value })}
                    className="w-full rounded border border-black/15 px-2 py-1"
                  >
                    {HERO_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="font-medium">Bestsellers window (days)</span>
              <input
                type="number"
                min={1}
                max={365}
                defaultValue={settings.bestsellersWindowDays}
                onBlur={(e) => void saveSettings({ bestsellersWindowDays: Number(e.target.value) || 30 })}
                className="w-full rounded border border-black/15 px-2 py-1"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Bestsellers type order</span>
              <input
                type="text"
                value={typeOrderInput}
                onChange={(e) => setTypeOrderInput(e.target.value)}
                onBlur={() => {
                  const arr = typeOrderInput
                    .split(",")
                    .map((s) => s.trim().toLowerCase())
                    .filter((s): s is BuyVerticalType => s === "groceries" || s === "shops" || s === "hardware");
                  if (arr.length) void saveSettings({ bestsellersTypeOrder: arr });
                }}
                className="w-full rounded border border-black/15 px-2 py-1"
              />
            </label>
          </div>
        </section>
      )}

      <section className="space-y-4 rounded-xl border border-black/10 p-4">
        <h2 className="text-lg font-semibold">Categories</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-black/10">
                <th className="py-2">Order</th>
                <th className="py-2">Label</th>
                <th className="py-2">Slug</th>
                <th className="py-2">Active</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((cat) => (
                <tr key={cat.id} className="border-b border-black/5">
                  <td className="py-2">{cat.sortOrder}</td>
                  <td className="py-2 font-medium">{cat.label}</td>
                  <td className="py-2 font-mono text-xs">{cat.slug}</td>
                  <td className="py-2">{cat.active ? "Yes" : "No"}</td>
                  <td className="flex gap-2 py-2">
                    <button type="button" onClick={() => void toggleCategory(cat)} className="rounded border px-2 py-1 text-xs">
                      {cat.active ? "Disable" : "Enable"}
                    </button>
                    <button type="button" onClick={() => void deleteCategory(cat.id)} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700">
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form onSubmit={createCategory} className="grid gap-2 md:grid-cols-5">
          <input value={newSlug} onChange={(e) => setNewSlug(e.target.value)} placeholder="slug (e.g. roofing)" required className="rounded border border-black/15 px-2 py-1 text-sm" />
          <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Label" required className="rounded border border-black/15 px-2 py-1 text-sm" />
          <input value={newImage} onChange={(e) => setNewImage(e.target.value)} placeholder="Image URL" className="rounded border border-black/15 px-2 py-1 text-sm" />
          <input type="number" value={newSort} onChange={(e) => setNewSort(e.target.value)} placeholder="Sort" className="rounded border border-black/15 px-2 py-1 text-sm" />
          <button type="submit" className="rounded bg-black px-3 py-1 text-sm font-medium text-white">Add category</button>
        </form>
      </section>

      <section className="space-y-4 rounded-xl border border-black/10 p-4">
        <h2 className="text-lg font-semibold">Hardware stores & approvals</h2>
        <div className="space-y-2">
          {stores.length === 0 && <p className="text-sm opacity-70">No hardware store applications yet.</p>}
          {stores.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 p-3 text-sm">
              <div>
                <div className="font-semibold">{s.name}</div>
                <div className="text-xs opacity-75">
                  {s.address || s.yard_address || "No address"} · Vehicles: {s.deliveryVehicleTypes.join(", ") || "boda"} · Status: <strong>{s.approval_status}</strong>
                </div>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => void updateApproval(s.id, "approved")} className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white">Approve</button>
                <button type="button" onClick={() => void updateApproval(s.id, "rejected")} className="rounded bg-amber-600 px-2.5 py-1 text-xs font-medium text-white">Reject</button>
                <button type="button" onClick={() => void updateApproval(s.id, "revoked")} className="rounded bg-red-700 px-2.5 py-1 text-xs font-medium text-white">Revoke</button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
