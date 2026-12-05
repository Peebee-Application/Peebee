"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, ConfirmDialog, ErrorNote, Field, inputCls, label, ugx, useWorkPermissions } from "../../../components/work/ui";
import { api, errorMessage } from "../../../lib/api";

import { Switch } from "../../../components/ui/Switch";
import { LaundrySupplies } from "./LaundrySupplies";

type LaundryItem = {
  id: string;
  name: string;
  category: string;
  washUgx: number | null;
  dryCleanUgx: number | null;
  ironUgx: number | null;
  maxCount: number;
  sortOrder: number;
  active: boolean;
};

type LaundryPackage = {
  id: string;
  name: string;
  description: string;
  minLb: number | null;
  maxLb: number | null;
  capacity?: string;
  notAllowed?: string[];
  bagProductId?: string | null;
  bagPriceUgx?: number | null;
  popular?: boolean;
  included?: string[];
  priceUgx: number;
  maxCount: number;
  sortOrder: number;
  active: boolean;
};

type LaundrySettings = {
  pricing: Record<string, "fixed" | "estimate">;
  offerMinPercent: number;
  offerMaxPercent: number;
  offerStepUgx: number;
  ridePayerPickup: "customer" | "provider" | "split";
  ridePayerDelivery: "customer" | "provider" | "split";
  rideSplitCustomerPercent: number;
  rideFeeUgx: number;
  overageUgxPerLb: number;
  pickupStartHour: number;
  pickupEndHour: number;
  pickupSlotMinutes: number;
  turnaroundDays: number;
  storeId: string;
  tipFreeEnabled: boolean;
  tipConditionalEnabled: boolean;
  tipMaxUgx: number;
  tipOntimeHours: number;
  commissionTiming: "on_payout" | "at_checkout";
  cancelCommission: "refund" | "keep";
  providerCommissionPercent: number;
  customerFeeEnabled: boolean;
  customerFeeType: "flat" | "percent";
  customerFeeValue: number;
  customerFeeMaxSharePercent: number;
};

const NEW_ITEM_ID = "__new__";
const NEW_PKG_ID = "__new_package__";
/** Item categories; the customer app groups items into filter chips by these. */
const ITEM_CATEGORIES = [
  { id: "clothing", label: "Everyday clothing" },
  { id: "traditional", label: "Traditional (gomesi, kanzu)" },
  { id: "suits", label: "Suits" },
  { id: "jackets", label: "Jackets" },
  { id: "home", label: "Home (sheets, curtains)" },
  { id: "bedding", label: "Bedding (duvets)" },
  { id: "school", label: "School" },
  { id: "shoes", label: "Shoes" },
];

const digits = (v: string) => v.replace(/[^\d]/g, "");

const lines = (v: string) => v.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 12);
type PolicyForm = { capacity: string; popular: boolean; included: string; notAllowed: string; bagProductId: string; bagPriceUgx: string };
/** Only the bag policy fields that actually changed, so a save works before migration 0182 too. */
function policyChanges(pkg: LaundryPackage, form: PolicyForm) {
  const out: Record<string, unknown> = {};
  if (form.capacity.trim() !== (pkg.capacity ?? "")) out.capacity = form.capacity.trim();
  if (form.popular !== !!pkg.popular) out.popular = form.popular;
  if (lines(form.included).join("\n") !== (pkg.included ?? []).join("\n")) out.included = lines(form.included);
  if (lines(form.notAllowed).join("\n") !== (pkg.notAllowed ?? []).join("\n")) out.notAllowed = lines(form.notAllowed);
  const productId = form.bagProductId.trim() || null;
  if (productId !== (pkg.bagProductId ?? null)) out.bagProductId = productId;
  const bagPrice = form.bagPriceUgx ? Number(form.bagPriceUgx) : null;
  if (productId && bagPrice != null && bagPrice !== (pkg.bagPriceUgx ?? null)) out.bagPriceUgx = bagPrice;
  return out;
}

export default function AdminLaundryPage() {
  const { canManage } = useWorkPermissions();
  const [tab, setTab] = useState<"settings" | "packages" | "items" | "store">("settings");

  const [settings, setSettings] = useState<LaundrySettings | null>(null);
  const [items, setItems] = useState<LaundryItem[]>([]);
  const [packages, setPackages] = useState<LaundryPackage[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Editing state for item
  const [editingItem, setEditingItem] = useState<LaundryItem | null>(null);
  const [itemForm, setItemForm] = useState<{
    name: string;
    category: string;
    washUgx: string;
    dryCleanUgx: string;
    ironUgx: string;
    maxCount: string;
    active: boolean;
  }>({ name: "", category: "clothing", washUgx: "", dryCleanUgx: "", ironUgx: "", maxCount: "50", active: true });

  // Editing state for package
  const [editingPkg, setEditingPkg] = useState<LaundryPackage | null>(null);
  const [pkgForm, setPkgForm] = useState<{
    name: string;
    description: string;
    capacity: string;
    popular: boolean;
    included: string;
    notAllowed: string;
    bagProductId: string;
    bagPriceUgx: string;
    priceUgx: string;
    active: boolean;
  }>({ name: "", description: "", capacity: "", popular: false, included: "", notAllowed: "", bagProductId: "", bagPriceUgx: "", priceUgx: "", active: true });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sRes, iRes] = await Promise.all([api.workAdminLaundrySettings(), api.workAdminLaundryItems()]);
      setSettings(sRes.settings);
      setItems(iRes.items);
      setPackages(iRes.packages);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const saveSettings = async (partial: Partial<LaundrySettings>) => {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await api.workAdminUpdateLaundrySettings(partial);
      setSettings(res.settings);
      setSuccess("Laundry settings saved.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveItem = async () => {
    if (!editingItem) return;
    setSaving(true);
    setError(null);
    try {
      const body = {
        name: itemForm.name.trim(),
        category: itemForm.category,
        washUgx: itemForm.washUgx ? Number(itemForm.washUgx) : null,
        dryCleanUgx: itemForm.dryCleanUgx ? Number(itemForm.dryCleanUgx) : null,
        ironUgx: itemForm.ironUgx ? Number(itemForm.ironUgx) : null,
        maxCount: Number(itemForm.maxCount) || 50,
        active: itemForm.active,
      };
      if (editingItem.id === NEW_ITEM_ID) await api.workAdminCreateLaundryItem(body);
      else await api.workAdminUpdateLaundryItem(editingItem.id, body);
      setEditingItem(null);
      await loadData();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSavePackage = async () => {
    if (!editingPkg) return;
    setSaving(true);
    setError(null);
    try {
      const base = { name: pkgForm.name.trim(), description: pkgForm.description, priceUgx: Number(pkgForm.priceUgx) || 0, active: pkgForm.active };
      if (editingPkg.id === NEW_PKG_ID) {
        await api.workAdminCreateLaundryPackage({ ...base, ...policyChanges(editingPkg, pkgForm) });
      } else {
        // The bag policy (migration 0182): sent only when changed.
        await api.workAdminUpdateLaundryPackage(editingPkg.id, { ...base, ...policyChanges(editingPkg, pkgForm) });
      }
      setEditingPkg(null);
      await loadData();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  /** Swap a package with its neighbour; renumbers in steps of 10 so the order stays stable. */
  const movePackage = async (index: number, dir: -1 | 1) => {
    const order = [...packages];
    const j = index + dir;
    if (j < 0 || j >= order.length) return;
    [order[index], order[j]] = [order[j], order[index]];
    setSaving(true);
    setError(null);
    try {
      const changed = order.map((p, i) => ({ p, sortOrder: (i + 1) * 10 })).filter(({ p, sortOrder }) => p.sortOrder !== sortOrder);
      for (const { p, sortOrder } of changed) await api.workAdminUpdateLaundryPackage(p.id, { sortOrder });
      await loadData();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePackage = async () => {
    if (!editingPkg || editingPkg.id === NEW_PKG_ID) return;
    if (!window.confirm(`Remove "${editingPkg.name}"? Customers will no longer see it.`)) return;
    setSaving(true);
    setError(null);
    try {
      await api.workAdminDeleteLaundryPackage(editingPkg.id);
      setEditingPkg(null);
      await loadData();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-sm text-ink-500">Loading laundry configuration...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Subnav */}
      <div className="filter-bar flex gap-2 border-b border-[var(--border-faint)] pb-3">
        <button
          type="button"
          onClick={() => setTab("settings")}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === "settings" ? "bg-gold text-ink" : "bg-[var(--surface-sunken)] text-ink-500 hover:text-ink"
          }`}
         data-active={tab === "settings"}>
          Pricing & Rules
        </button>
        <button
          type="button"
          onClick={() => setTab("packages")}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === "packages" ? "bg-gold text-ink" : "bg-[var(--surface-sunken)] text-ink-500 hover:text-ink"
          }`}
         data-active={tab === "packages"}>
          Packages ({packages.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("items")}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === "items" ? "bg-gold text-ink" : "bg-[var(--surface-sunken)] text-ink-500 hover:text-ink"
          }`}
         data-active={tab === "items"}>
          Clothes Catalogue ({items.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("store")}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === "store" ? "bg-gold text-ink" : "bg-[var(--surface-sunken)] text-ink-500 hover:text-ink"
          }`}
         data-active={tab === "store"}>
          Laundry store
        </button>
      </div>

      {error && <ErrorNote message={error} />}
      {success && <div className="rounded-xl bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-600">{success}</div>}

      {/* Settings Tab */}
      {tab === "settings" && settings && (
        <div className="space-y-6">
          {/* Pricing Modes */}
          <div className="rounded-2xl border border-[var(--border-faint)] bg-[var(--surface-raised)] p-4 space-y-4">
            <h2 className="text-sm font-bold text-ink">Pricing Modes (Fixed vs Estimate)</h2>
            <p className="text-xs text-ink-500">
              Fixed mode applies set catalogue rates. Estimate mode allows the customer to submit an offer within the min/max slider band.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {(["wash_fold", "dry_clean", "iron", "custom"] as const).map((svc) => (
                <div key={svc} className="flex items-center justify-between rounded-xl border border-[var(--border-faint)] p-3">
                  <div>
                    <span className="text-xs font-bold text-ink capitalize">{svc.replace("_", " & ")}</span>
                    <p className="text-[10px] text-ink-500">{settings.pricing[svc] === "fixed" ? "Admin sets exact price" : "Customer can make offer"}</p>
                  </div>
                  <select
                    value={settings.pricing[svc]}
                    onChange={(e) => void saveSettings({ pricing: { ...settings.pricing, [svc]: e.target.value as any } })}
                    disabled={!canManage || saving}
                    className="w-32 text-xs"
                  >
                    <option value="fixed">Fixed</option>
                    <option value="estimate">Estimate (Offer)</option>
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Offer Band Settings */}
          <div className="rounded-2xl border border-[var(--border-faint)] bg-[var(--surface-raised)] p-4 space-y-3">
            <h2 className="text-sm font-bold text-ink">Offer Slider Band</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Min Offer (%)">
                <input
                  type="text"
                  value={settings.offerMinPercent}
                  onChange={(e) => void saveSettings({ offerMinPercent: Number(digits(e.target.value)) })}
                  disabled={!canManage || saving}
                  className={inputCls}
                />
              </Field>
              <Field label="Max Offer (%)">
                <input
                  type="text"
                  value={settings.offerMaxPercent}
                  onChange={(e) => void saveSettings({ offerMaxPercent: Number(digits(e.target.value)) })}
                  disabled={!canManage || saving}
                  className={inputCls}
                />
              </Field>
              <Field label="Slider Step (UGX)">
                <input
                  type="text"
                  value={settings.offerStepUgx}
                  onChange={(e) => void saveSettings({ offerStepUgx: Number(digits(e.target.value)) })}
                  disabled={!canManage || saving}
                  className={inputCls}
                />
              </Field>
            </div>
          </div>

          {/* Commission & Fee Rules */}
          <div className="rounded-2xl border border-[var(--border-faint)] bg-[var(--surface-raised)] p-4 space-y-4">
            <h2 className="text-sm font-bold text-ink">Peebee Commission & Service Fee</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-3">
                <Field label="Provider Commission (%)">
                  <input
                    type="text"
                    value={settings.providerCommissionPercent}
                    onChange={(e) => void saveSettings({ providerCommissionPercent: Number(digits(e.target.value)) })}
                    disabled={!canManage || saving}
                    className={inputCls}
                  />
                </Field>
                <div className="flex items-center justify-between rounded-xl border border-[var(--border-faint)] p-3">
                  <div>
                    <span className="text-xs font-bold text-ink">Commission Timing</span>
                    <p className="text-[10px] text-ink-500">
                      {settings.commissionTiming === "at_checkout" ? "Taken immediately at customer checkout" : "Withheld from provider payout"}
                    </p>
                  </div>
                  <select
                    value={settings.commissionTiming}
                    onChange={(e) => void saveSettings({ commissionTiming: e.target.value as any })}
                    disabled={!canManage || saving}
                    className="w-36 text-xs"
                  >
                    <option value="on_payout">On Payout</option>
                    <option value="at_checkout">At Checkout</option>
                  </select>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-[var(--border-faint)] p-3">
                  <div>
                    <span className="text-xs font-bold text-ink">Cancellation Rule</span>
                    <p className="text-[10px] text-ink-500">
                      {settings.cancelCommission === "refund" ? "Full refund to customer" : "Peebee keeps checkout fees"}
                    </p>
                  </div>
                  <select
                    value={settings.cancelCommission}
                    onChange={(e) => void saveSettings({ cancelCommission: e.target.value as any })}
                    disabled={!canManage || saving}
                    className="w-32 text-xs"
                  >
                    <option value="refund">Refund All</option>
                    <option value="keep">Keep Fees</option>
                  </select>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-[var(--border-faint)] p-3">
                  <div>
                    <span className="text-xs font-bold text-ink">Customer Checkout Fee</span>
                    <p className="text-[10px] text-ink-500">Automatic surcharge added at checkout</p>
                  </div>
                  <Switch
                    checked={settings.customerFeeEnabled}
                    onChange={(e) => void saveSettings({ customerFeeEnabled: e.target.checked })}
                    disabled={!canManage || saving}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Logistics & Rider Splits */}
          <div className="rounded-2xl border border-[var(--border-faint)] bg-[var(--surface-raised)] p-4 space-y-4">
            <h2 className="text-sm font-bold text-ink">Logistics & Rider Ride Fees</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Pickup Ride Payer">
                <select
                  value={settings.ridePayerPickup}
                  onChange={(e) => void saveSettings({ ridePayerPickup: e.target.value as any })}
                  disabled={!canManage || saving}
                  className="w-full text-xs"
                >
                  <option value="customer">Customer Pays</option>
                  <option value="provider">Provider Pays</option>
                  <option value="split">Split</option>
                </select>
              </Field>
              <Field label="Delivery Ride Payer">
                <select
                  value={settings.ridePayerDelivery}
                  onChange={(e) => void saveSettings({ ridePayerDelivery: e.target.value as any })}
                  disabled={!canManage || saving}
                  className="w-full text-xs"
                >
                  <option value="customer">Customer Pays</option>
                  <option value="provider">Provider Pays</option>
                  <option value="split">Split</option>
                </select>
              </Field>
              <Field label="Ride Fee (UGX per leg)">
                <input
                  type="text"
                  value={settings.rideFeeUgx}
                  onChange={(e) => void saveSettings({ rideFeeUgx: Number(digits(e.target.value)) })}
                  disabled={!canManage || saving}
                  className={inputCls}
                />
              </Field>
              <Field label="First pickup slot (hour, 0–23)">
                <input
                  type="text"
                  value={settings.pickupStartHour}
                  onChange={(e) => void saveSettings({ pickupStartHour: Math.min(23, Number(digits(e.target.value))) })}
                  disabled={!canManage || saving}
                  className={inputCls}
                />
              </Field>
              <Field label="Pickups end at (hour, 0–23)">
                <input
                  type="text"
                  value={settings.pickupEndHour}
                  onChange={(e) => void saveSettings({ pickupEndHour: Math.min(23, Number(digits(e.target.value))) })}
                  disabled={!canManage || saving}
                  className={inputCls}
                />
              </Field>
              <Field label="Pickup slot length (minutes)">
                <select
                  value={settings.pickupSlotMinutes}
                  onChange={(e) => void saveSettings({ pickupSlotMinutes: Number(e.target.value) })}
                  disabled={!canManage || saving}
                  className="w-full text-xs"
                >
                  <option value={30}>30 minutes</option>
                  <option value={60}>1 hour</option>
                  <option value={120}>2 hours</option>
                </select>
              </Field>
              <Field label="Turnaround (days)">
                <input
                  type="text"
                  value={settings.turnaroundDays}
                  onChange={(e) => void saveSettings({ turnaroundDays: Math.max(1, Number(digits(e.target.value))) })}
                  disabled={!canManage || saving}
                  className={inputCls}
                />
              </Field>
            </div>
          </div>
        </div>
      )}

      {/* Packages Tab */}
      {tab === "packages" && (
        <div className="space-y-4">
          {canManage && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-ink-500">Customers see these names, prices and this order. Past orders keep the name they were booked with.</p>
              <button
                type="button"
                onClick={() => {
                  setEditingPkg({ id: NEW_PKG_ID, name: "", description: "", minLb: null, maxLb: null, capacity: "", notAllowed: [], bagProductId: null, bagPriceUgx: null, popular: false, included: [], priceUgx: 0, maxCount: 10, sortOrder: 0, active: true });
                  setPkgForm({ name: "", description: "", capacity: "", popular: false, included: "", notAllowed: "", bagProductId: "", bagPriceUgx: "", priceUgx: "", active: true });
                }}
                className="shrink-0 rounded-xl bg-gold px-4 py-2 text-xs font-bold text-ink"
              >
                Add package
              </button>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {packages.map((pkg, index) => (
              <div key={pkg.id} className="flex flex-col justify-between rounded-2xl border border-[var(--border-faint)] bg-[var(--surface-raised)] p-4">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-ink">{pkg.name}</span>
                    <Badge tone={pkg.active && pkg.priceUgx > 0 ? "active" : "muted"}>
                      {pkg.active && pkg.priceUgx > 0 ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink-500">{pkg.description || "No description"}</p>
                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="text-ink-500">Size:</span>
                    <span className="font-medium text-ink">{pkg.capacity || "Not set"}{pkg.popular ? " · Popular" : ""}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs">
                    <span className="text-ink-500">Bag product:</span>
                    <span className="font-medium text-ink">{pkg.bagProductId ? (pkg.bagPriceUgx != null ? ugx(pkg.bagPriceUgx) : "Linked") : "Not linked"}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs">
                    <span className="text-ink-500">Base Price:</span>
                    <span className="font-bold text-ink">{ugx(pkg.priceUgx)}</span>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-[var(--border-faint)] flex items-center justify-between gap-2">
                  <div className="flex gap-1">
                    <button type="button" aria-label={`Move ${pkg.name} up`} disabled={!canManage || saving || index === 0} onClick={() => void movePackage(index, -1)}
                      className="rounded-lg bg-[var(--surface-sunken)] px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-gold/20 disabled:opacity-40">↑</button>
                    <button type="button" aria-label={`Move ${pkg.name} down`} disabled={!canManage || saving || index === packages.length - 1} onClick={() => void movePackage(index, 1)}
                      className="rounded-lg bg-[var(--surface-sunken)] px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-gold/20 disabled:opacity-40">↓</button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPkg(pkg);
                      setPkgForm({
                        name: pkg.name,
                        description: pkg.description,
                        capacity: pkg.capacity ?? "",
                        notAllowed: (pkg.notAllowed ?? []).join("\n"),
                        bagProductId: pkg.bagProductId ?? "",
                        bagPriceUgx: pkg.bagPriceUgx != null ? String(pkg.bagPriceUgx) : "",
                        popular: !!pkg.popular,
                        included: (pkg.included ?? []).join("\n"),
                        priceUgx: String(pkg.priceUgx),
                        active: pkg.active,
                      });
                    }}
                    className="rounded-lg bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-ink hover:bg-gold/20"
                  >
                    Edit Package
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Clothes Catalogue Tab */}
      {tab === "items" && (
        <div className="space-y-4">
          {canManage && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setEditingItem({ id: NEW_ITEM_ID, name: "", category: "clothing", washUgx: null, dryCleanUgx: null, ironUgx: null, maxCount: 50, sortOrder: 0, active: true });
                  setItemForm({ name: "", category: "clothing", washUgx: "", dryCleanUgx: "", ironUgx: "", maxCount: "50", active: true });
                }}
                className="rounded-xl bg-gold px-4 py-2 text-xs font-bold text-ink"
              >
                Add item
              </button>
            </div>
          )}
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-faint)] bg-[var(--surface-raised)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-faint)] bg-[var(--surface-sunken)] text-ink-500">
                <tr>
                  <th className="p-3">Item Name</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Wash Price</th>
                  <th className="p-3">Dry Clean Price</th>
                  <th className="p-3">Iron Price</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-faint)]">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--surface-sunken)]/50">
                    <td className="p-3 font-semibold text-ink">{item.name}</td>
                    <td className="p-3 text-ink-500 capitalize">{item.category}</td>
                    <td className="p-3 text-ink">{item.washUgx ? ugx(item.washUgx) : "—"}</td>
                    <td className="p-3 text-ink">{item.dryCleanUgx ? ugx(item.dryCleanUgx) : "—"}</td>
                    <td className="p-3 text-ink">{item.ironUgx ? ugx(item.ironUgx) : "—"}</td>
                    <td className="p-3">
                      <Badge tone={item.active ? "active" : "muted"}>{item.active ? "Active" : "Inactive"}</Badge>
                    </td>
                    <td className="p-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingItem(item);
                          setItemForm({
                            name: item.name,
                            category: item.category,
                            washUgx: item.washUgx ? String(item.washUgx) : "",
                            dryCleanUgx: item.dryCleanUgx ? String(item.dryCleanUgx) : "",
                            ironUgx: item.ironUgx ? String(item.ironUgx) : "",
                            maxCount: String(item.maxCount),
                            active: item.active,
                          });
                        }}
                        className="rounded-lg bg-[var(--surface-sunken)] px-2.5 py-1 text-xs font-semibold text-ink hover:bg-gold/20"
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "store" && settings && (
        <LaundrySupplies storeId={settings.storeId ?? ""} canManage={canManage} onSaveStoreId={(storeId) => saveSettings({ storeId })} />
      )}

      {/* Edit Item Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-ink">{editingItem.id === NEW_ITEM_ID ? "Add Item" : `Edit Item: ${editingItem.name}`}</h3>
            <div className="space-y-3">
              <Field label="Name">
                <input
                  type="text"
                  value={itemForm.name}
                  onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="Category (customer filter chip)">
                <select
                  value={itemForm.category}
                  onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}
                  className={inputCls}
                >
                  {[...ITEM_CATEGORIES, ...(ITEM_CATEGORIES.some((c) => c.id === itemForm.category) ? [] : [{ id: itemForm.category, label: itemForm.category }])].map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Wash (UGX)">
                  <input
                    type="text"
                    value={itemForm.washUgx}
                    onChange={(e) => setItemForm({ ...itemForm, washUgx: digits(e.target.value) })}
                    placeholder="None"
                    className={inputCls}
                  />
                </Field>
                <Field label="Dry Clean (UGX)">
                  <input
                    type="text"
                    value={itemForm.dryCleanUgx}
                    onChange={(e) => setItemForm({ ...itemForm, dryCleanUgx: digits(e.target.value) })}
                    placeholder="None"
                    className={inputCls}
                  />
                </Field>
                <Field label="Iron (UGX)">
                  <input
                    type="text"
                    value={itemForm.ironUgx}
                    onChange={(e) => setItemForm({ ...itemForm, ironUgx: digits(e.target.value) })}
                    placeholder="None"
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs font-semibold text-ink">Active in Customer Menu</span>
                <Switch checked={itemForm.active} onChange={(e) => setItemForm({ ...itemForm, active: e.target.checked })} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-faint)]">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-ink-500 hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveItem()}
                disabled={saving}
                className="rounded-xl bg-gold px-4 py-2 text-xs font-bold text-ink"
              >
                {saving ? "Saving..." : "Save Item"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Package Modal */}
      {editingPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-ink">{editingPkg.id === NEW_PKG_ID ? "Add Package" : `Edit Package: ${editingPkg.name}`}</h3>
            <div className="space-y-3">
              <Field label="Name">
                <input
                  type="text"
                  value={pkgForm.name}
                  onChange={(e) => setPkgForm({ ...pkgForm, name: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="Description">
                <input
                  type="text"
                  value={pkgForm.description}
                  onChange={(e) => setPkgForm({ ...pkgForm, description: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Service price per bag (UGX)">
                  <input type="text" value={pkgForm.priceUgx} onChange={(e) => setPkgForm({ ...pkgForm, priceUgx: digits(e.target.value) })} className={inputCls} />
                </Field>
                <Field label="Size / capacity">
                  <input type="text" maxLength={80} placeholder="Fits about 20 shirts" value={pkgForm.capacity} onChange={(e) => setPkgForm({ ...pkgForm, capacity: e.target.value })} className={inputCls} />
                </Field>
              </div>
              <Field label="Allowed in the bag (one per line)">
                <textarea rows={3} value={pkgForm.included} onChange={(e) => setPkgForm({ ...pkgForm, included: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Not allowed: charged per item (one per line)">
                <textarea rows={3} value={pkgForm.notAllowed} onChange={(e) => setPkgForm({ ...pkgForm, notAllowed: e.target.value })} className={inputCls} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Bag product ID (Peebee store)">
                  <input type="text" placeholder="Store product ID" value={pkgForm.bagProductId} onChange={(e) => setPkgForm({ ...pkgForm, bagProductId: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Bag product price (UGX)">
                  <input type="text" disabled={!pkgForm.bagProductId.trim()} value={pkgForm.bagPriceUgx} onChange={(e) => setPkgForm({ ...pkgForm, bagPriceUgx: digits(e.target.value) })} className={inputCls} />
                </Field>
              </div>
              <p className="text-[11px] text-ink-500">The bag is a normal store product, bought once and reused. Its price here updates the store product.</p>
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs font-semibold text-ink">Popular (highlighted for customers)</span>
                <Switch checked={pkgForm.popular} onChange={(e) => setPkgForm({ ...pkgForm, popular: e.target.checked })} />
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs font-semibold text-ink">Active</span>
                <Switch checked={pkgForm.active} onChange={(e) => setPkgForm({ ...pkgForm, active: e.target.checked })} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-faint)]">
              {editingPkg.id !== NEW_PKG_ID && canManage ? (
                <button
                  type="button"
                  onClick={() => void handleDeletePackage()}
                  disabled={saving}
                  className="mr-auto rounded-xl px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-500/10"
                >
                  Remove
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setEditingPkg(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-ink-500 hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSavePackage()}
                disabled={saving}
                className="rounded-xl bg-gold px-4 py-2 text-xs font-bold text-ink"
              >
                {saving ? "Saving..." : "Save Package"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
