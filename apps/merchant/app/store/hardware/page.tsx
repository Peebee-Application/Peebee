"use client";

import { useEffect, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://api.peebee.online";

const SUBCATEGORY_OPTIONS = [
  { slug: "building-materials", label: "Building materials" },
  { slug: "tools", label: "Tools" },
  { slug: "garden", label: "Garden" },
  { slug: "plumbing", label: "Plumbing" },
  { slug: "electrical", label: "Electrical" },
  { slug: "paint", label: "Paint" },
  { slug: "cement-aggregates", label: "Cement & aggregates" },
];

const VEHICLE_OPTIONS: Array<{ key: "boda" | "car" | "pickup" | "truck"; label: string }> = [
  { key: "boda", label: "Boda delivery" },
  { key: "car", label: "Car delivery" },
  { key: "pickup", label: "Pickup delivery" },
  { key: "truck", label: "Truck delivery" },
];

export default function MerchantHardwareProfilePage() {
  const [subcategories, setSubcategories] = useState<string[]>([]);
  const [vehicles, setVehicles] = useState<Array<"boda" | "car" | "pickup" | "truck">>(["boda"]);
  const [bulkyHandling, setBulkyHandling] = useState(false);
  const [yardAddress, setYardAddress] = useState("");
  const [tradingLicenceUrl, setTradingLicenceUrl] = useState("");
  const [approvalStatus, setApprovalStatus] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function authHeaders(): Record<string, string> {
    const token = typeof window !== "undefined" ? localStorage.getItem("peebee_token") : null;
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(`${API_BASE}/v1/merchants/me/store/hardware-profile`, { headers: authHeaders() });
        if (!res.ok) return;
        const data = await res.json();
        if (data.profile) {
          setSubcategories(Array.isArray(data.profile.subcategories) ? data.profile.subcategories : []);
          setVehicles(Array.isArray(data.profile.deliveryVehicleTypes) && data.profile.deliveryVehicleTypes.length ? data.profile.deliveryVehicleTypes : ["boda"]);
          setBulkyHandling(Boolean(data.profile.bulkyHandling));
          setYardAddress(data.profile.yardAddress || "");
          setTradingLicenceUrl(data.profile.tradingLicenceUrl || "");
          setApprovalStatus(data.profile.approvalStatus || "pending");
        }
      } catch {
        // Leave defaults when offline
      }
    })();
  }, []);

  function toggleSubcategory(slug: string) {
    setSubcategories((prev) => (prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]));
  }

  function toggleVehicle(key: "boda" | "car" | "pickup" | "truck") {
    setVehicles((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((v) => v !== key) : prev;
      }
      return [...prev, key];
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch(`${API_BASE}/v1/merchants/me/store/hardware-profile`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          subcategories,
          deliveryVehicleTypes: vehicles,
          bulkyHandling,
          yardAddress: yardAddress.trim() || null,
          tradingLicenceUrl: tradingLicenceUrl.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || data.error || "Could not save hardware profile.");
      } else {
        setApprovalStatus(data.approvalStatus || "pending");
        setMessage("Hardware store profile saved. Approval status: " + (data.approvalStatus || "pending"));
      }
    } catch {
      setError("Network error while saving hardware profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">Hardware store profile</h1>
        <p className="mt-1 text-sm opacity-75">
          Register your store under Peebee Buy → Hardware. Choose your subcategories, delivery vehicle types, and yard details.
        </p>
        {approvalStatus && (
          <p className="mt-2 text-sm font-semibold">
            Approval status: <span className="uppercase">{approvalStatus}</span>
          </p>
        )}
      </div>

      {error && <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
      {message && <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</div>}

      <form onSubmit={save} className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Subcategories</legend>
          <div className="flex flex-wrap gap-2">
            {SUBCATEGORY_OPTIONS.map((opt) => {
              const active = subcategories.includes(opt.slug);
              return (
                <button
                  key={opt.slug}
                  type="button"
                  onClick={() => toggleSubcategory(opt.slug)}
                  className={`rounded-full px-3 py-1.5 text-sm font-medium border ${active ? "bg-ink text-cream border-ink" : "border-black/15"}`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Delivery vehicle types</legend>
          <div className="flex flex-wrap gap-2">
            {VEHICLE_OPTIONS.map((opt) => {
              const active = vehicles.includes(opt.key);
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => toggleVehicle(opt.key)}
                  className={`rounded-full px-3 py-1.5 text-sm font-medium border ${active ? "bg-ink text-cream border-ink" : "border-black/15"}`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={bulkyHandling} onChange={(e) => setBulkyHandling(e.target.checked)} />
          Handles bulky / heavy building materials (cement, iron sheets, timber, rebar)
        </label>

        <label className="block space-y-1 text-sm">
          <span className="font-semibold">Yard / loading bay address</span>
          <input
            type="text"
            value={yardAddress}
            onChange={(e) => setYardAddress(e.target.value)}
            placeholder="e.g. Sixth Street Industrial Yard, Kampala"
            className="w-full rounded-lg border border-black/15 px-3 py-2"
          />
        </label>

        <label className="block space-y-1 text-sm">
          <span className="font-semibold">Trading licence document URL (optional)</span>
          <input
            type="url"
            value={tradingLicenceUrl}
            onChange={(e) => setTradingLicenceUrl(e.target.value)}
            placeholder="https://..."
            className="w-full rounded-lg border border-black/15 px-3 py-2"
          />
        </label>

        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-cream disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save hardware profile"}
        </button>
      </form>
    </main>
  );
}
