"use client";

import { useEffect, useState } from "react";
import { Check, Package, ShieldCheck, X } from "lucide-react";
import { errorMessage } from "../../lib/api";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://api.peebee.online";

type GroceryOrder = {
  id: string;
  stage: string;
  merchant_order_status: string;
  merchant_pickup_code: string | null;
  estimated_total: number;
  delivery_fee: number;
  customer_first_name: string;
  created_at: string;
  items: Array<{ id: string; name: string; quantity: number; unit_price: number | null; note: string | null }>;
};

export default function MerchantOrdersPage() {
  const [orders, setOrders] = useState<GroceryOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [groceryMode, setGroceryMode] = useState<"supermarket" | "grocery_shop" | "specialty">("grocery_shop");
  const [inventoryMode, setInventoryMode] = useState<"stock_managed" | "confirm_availability">("stock_managed");
  const [serviceArea, setServiceArea] = useState("");
  const [profileSaved, setProfileSaved] = useState("");

  function authHeaders(): Record<string, string> {
    const token = typeof window !== "undefined" ? localStorage.getItem("peebee_token") : null;
    const merchantId = typeof window !== "undefined" ? localStorage.getItem("peebee_merchant_id") : null;
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(merchantId ? { "X-Merchant-Id": merchantId } : {}),
    };
  }

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/v1/merchants/me/grocery-orders`, { headers: authHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || "Unable to load orders");
      setOrders(data.orders || []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function runAction(orderId: string, action: "accept" | "confirm_availability" | "packing" | "ready_for_pickup" | "decline") {
    setBusyId(orderId);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/v1/merchants/me/grocery-orders/${orderId}/action`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || "Action failed");
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileSaved("");
    setError("");
    try {
      const res = await fetch(`${API_BASE}/v1/merchants/me/store/grocery-profile`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ groceryMode, inventoryMode, serviceArea: serviceArea.trim() || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || "Could not save profile");
      setProfileSaved("Grocery operating mode saved.");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="pv-main pv-stack" data-testid="merchant-grocery-orders">
      <header className="pv-greeting">
        <p className="pv-date-eyebrow">Merchant Fulfillment</p>
        <h1 className="pv-title">Incoming Orders</h1>
      </header>

      <div className="pv-kpis pv-kpis--3" aria-label="Order summary">
        <div className="pv-kpi pv-kpi--hero">
          <span className="pv-well"><Package size={20} aria-hidden /></span>
          <span className="pv-kpi-label">Incoming orders</span>
          <strong className="pv-kpi-value">{orders.length}</strong>
          <span className="pv-kpi-sub">Active fulfillment queue</span>
        </div>
        <div className="pv-kpi">
          <span className="pv-well pv-well--gold"><ShieldCheck size={20} aria-hidden /></span>
          <span className="pv-kpi-label">Pending review</span>
          <strong className="pv-kpi-value">{orders.filter((o) => o.merchant_order_status === "pending").length}</strong>
          <span className="pv-kpi-sub pv-kpi-sub--gold">Awaiting acceptance</span>
        </div>
        <div className="pv-kpi">
          <span className="pv-well pv-well--green"><Check size={20} aria-hidden /></span>
          <span className="pv-kpi-label">Order value</span>
          <strong className="pv-kpi-value">UGX {orders.reduce((sum, o) => sum + Number(o.estimated_total || 0), 0).toLocaleString()}</strong>
          <span className="pv-kpi-sub pv-kpi-sub--up">Estimated total</span>
        </div>
      </div>

      {error && <p role="alert" className="pv-alert">{error}</p>}

      <form onSubmit={saveProfile} className="pv-card space-y-3 p-4">
        <h2 className="pv-h2">Grocery Shop &amp; Inventory Mode</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="pv-field">
            <span>Storefront type</span>
            <select value={groceryMode} onChange={(e) => setGroceryMode(e.target.value as any)}>
              <option value="supermarket">Supermarket</option>
              <option value="grocery_shop">Independent Grocery Shop / Stall</option>
              <option value="specialty">Specialty Grocer</option>
            </select>
          </label>
          <label className="pv-field">
            <span>Inventory mode</span>
            <select value={inventoryMode} onChange={(e) => setInventoryMode(e.target.value as any)}>
              <option value="stock_managed">Stock-managed (instant reserve)</option>
              <option value="confirm_availability">Confirm availability first</option>
            </select>
          </label>
          <label className="pv-field">
            <span>Service area (optional)</span>
            <input value={serviceArea} onChange={(e) => setServiceArea(e.target.value)} placeholder="e.g. Kitoro & Bugonga" />
          </label>
        </div>
        <div className="flex items-center gap-3">
          <button type="submit" className="pv-button pv-button--primary">Save operating mode</button>
          {profileSaved && <span className="text-sm font-semibold text-green-700">{profileSaved}</span>}
        </div>
      </form>

      {loading ? (
        <p className="pv-muted">Loading incoming orders…</p>
      ) : orders.length === 0 ? (
        <div className="pv-card p-6 text-center">
          <Package className="mx-auto mb-2 h-8 w-8 text-gold" />
          <p className="font-bold">No incoming online orders yet</p>
          <p className="pv-muted text-sm">New Supermarket and Grocery Shop orders will appear here with rider pickup PINs.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <div key={order.id} className="pv-card space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-black text-ink">Order for {order.customer_first_name}</p>
                  <p className="text-xs text-ink-500">
                    Stage: {order.stage} · Status: <strong>{order.merchant_order_status.replaceAll("_", " ")}</strong> · UGX {Number(order.estimated_total || 0).toLocaleString()}
                  </p>
                </div>
                {order.merchant_pickup_code && (
                  <div className="flex items-center gap-1.5 rounded-xl bg-[#0a0a0a] px-3 py-1.5 font-mono text-sm font-black text-gold">
                    <ShieldCheck className="h-4 w-4" /> Pickup PIN: {order.merchant_pickup_code}
                  </div>
                )}
              </div>

              <ul className="space-y-1 text-sm">
                {order.items.map((it) => (
                  <li key={it.id} className="flex justify-between">
                    <span>{it.quantity} × {it.name}</span>
                    {it.unit_price != null && <span>UGX {(it.unit_price * it.quantity).toLocaleString()}</span>}
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap gap-2 pt-1">
                {order.merchant_order_status === "availability_requested" && (
                  <button type="button" disabled={busyId === order.id} onClick={() => void runAction(order.id, "confirm_availability")} className="pv-button pv-button--primary">
                    <Check size={16} /> Confirm availability
                  </button>
                )}
                {order.merchant_order_status === "pending_merchant" && (
                  <button type="button" disabled={busyId === order.id} onClick={() => void runAction(order.id, "accept")} className="pv-button pv-button--primary">
                    <Check size={16} /> Accept order
                  </button>
                )}
                {order.merchant_order_status === "accepted" && (
                  <button type="button" disabled={busyId === order.id} onClick={() => void runAction(order.id, "packing")} className="pv-button">
                    Mark packing
                  </button>
                )}
                {["accepted", "packing"].includes(order.merchant_order_status) && (
                  <button type="button" disabled={busyId === order.id} onClick={() => void runAction(order.id, "ready_for_pickup")} className="pv-button pv-button--primary">
                    Ready for rider pickup
                  </button>
                )}
                {["pending_merchant", "availability_requested"].includes(order.merchant_order_status) && (
                  <button type="button" disabled={busyId === order.id} onClick={() => void runAction(order.id, "decline")} className="pv-button">
                    <X size={16} /> Decline &amp; release stock
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
