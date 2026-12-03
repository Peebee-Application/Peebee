"use client";

import { useCallback, useEffect, useState } from "react";
import type { WorkLaundrySupply } from "@peebee/shared";
import { Badge, ErrorNote, Field, inputCls, ugx } from "../../../components/work/ui";
import { Switch } from "../../../components/ui/Switch";
import { api, errorMessage } from "../../../lib/api";

type Form = { title: string; description: string; price: string; kind: string; images: string; active: boolean; sortOrder: string };
const EMPTY: Form = { title: "", description: "", price: "", kind: "", images: "", active: true, sortOrder: "0" };
const digits = (v: string) => v.replace(/[^\d]/g, "");

/**
 * Laundry store: supplies (bags in every size, zipper covers…) are normal products in the chosen Peebee store, so
 * customers buy them through the usual cart, checkout and delivery. Bags are linked to a package's policy and
 * service price from the Packages tab (Bag product ID).
 */
export function LaundrySupplies({ storeId, canManage, onSaveStoreId }: { storeId: string; canManage: boolean; onSaveStoreId: (id: string) => Promise<void> }) {
  const [storeDraft, setStoreDraft] = useState(storeId);
  const [store, setStore] = useState<{ id: string; name: string } | null>(null);
  const [products, setProducts] = useState<WorkLaundrySupply[]>([]);
  const [editing, setEditing] = useState<WorkLaundrySupply | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.workAdminLaundrySupplies().then((r) => { setStore(r.store); setProducts(r.products); }).catch((err) => setError(errorMessage(err)));
  }, []);
  useEffect(() => { load(); }, [load, storeId]);

  const open = (p: WorkLaundrySupply | "new") => {
    setEditing(p);
    setForm(p === "new" ? { ...EMPTY, sortOrder: String(products.length) } : {
      title: p.title, description: p.description, price: String(p.price), kind: p.kind, images: p.images.join("\n"), active: p.active, sortOrder: String(p.sortOrder),
    });
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setError(null);
    const input = {
      title: form.title.trim(), description: form.description.trim(), price: Number(form.price) || 0, kind: form.kind.trim(),
      images: form.images.split("\n").map((s) => s.trim()).filter(Boolean), active: form.active, sortOrder: Number(form.sortOrder) || 0,
    };
    try {
      if (editing === "new") await api.workAdminCreateLaundrySupply(input);
      else await api.workAdminUpdateLaundrySupply(editing.id, input);
      setEditing(null);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[var(--surface-raised)] p-4">
        <h2 className="text-sm font-bold text-ink">Laundry store</h2>
        <p className="text-xs text-ink-500">
          Supplies are normal products in this Peebee store, sold through the usual cart, checkout and delivery. Leave it empty to hide the Laundry store section in the app.
        </p>
        <div className="flex items-end gap-2">
          <Field label="Store ID">
            <input type="text" value={storeDraft} onChange={(e) => setStoreDraft(e.target.value)} disabled={!canManage || busy} className={inputCls} placeholder="store_…" />
          </Field>
          {canManage && storeDraft.trim() !== storeId && (
            <button type="button" disabled={busy} onClick={() => { setBusy(true); void onSaveStoreId(storeDraft.trim()).finally(() => setBusy(false)); }} className="rounded-xl bg-gold px-4 py-2 text-xs font-bold text-ink">
              Save
            </button>
          )}
        </div>
        {store && <p className="text-xs text-ink-500">Selling as <span className="font-semibold text-ink">{store.name}</span>.</p>}
      </div>

      {error && <ErrorNote message={error} />}

      {store && (
        <>
          {canManage && (
            <div className="flex justify-end">
              <button type="button" onClick={() => open("new")} className="rounded-xl bg-gold px-4 py-2 text-xs font-bold text-ink">Add product</button>
            </div>
          )}
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-faint)] bg-[var(--surface-raised)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-faint)] bg-[var(--surface-sunken)] text-ink-500">
                <tr><th className="p-3">Order</th><th className="p-3">Product</th><th className="p-3">Size / type</th><th className="p-3">Price</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-faint)]">
                {products.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-ink-500">No supplies yet. Add bags and zipper covers here.</td></tr>}
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="p-3 text-ink-500">{p.sortOrder}</td>
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        {p.images[0] ? <img src={p.images[0]} alt="" className="h-9 w-9 rounded-lg object-cover" /> : <span className="h-9 w-9 rounded-lg bg-[var(--surface-sunken)]" />}
                        <div><p className="font-semibold text-ink">{p.title}</p><p className="font-mono text-[10px] text-ink-500">{p.id}</p></div>
                      </div>
                    </td>
                    <td className="p-3 text-ink-500">{p.kind || "—"}</td>
                    <td className="p-3 text-ink">{ugx(p.price)}</td>
                    <td className="p-3"><Badge tone={p.active ? "active" : "muted"}>{p.active ? "Active" : "Hidden"}</Badge></td>
                    <td className="p-3 text-right">
                      {canManage && <button type="button" onClick={() => open(p)} className="rounded-lg bg-[var(--surface-sunken)] px-2.5 py-1 text-xs font-semibold text-ink hover:bg-gold/20">Edit</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-500">For a bag, copy its product ID into the matching package (Packages tab → Bag product ID) to link its bag policy and service price.</p>
        </>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-xl">
            <h3 className="text-sm font-bold text-ink">{editing === "new" ? "Add laundry supply" : `Edit: ${editing.title}`}</h3>
            <div className="space-y-3">
              <Field label="Name"><input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputCls} /></Field>
              <Field label="Description"><textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputCls} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Price (UGX)"><input type="text" inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: digits(e.target.value) })} className={inputCls} /></Field>
                <Field label="Display order"><input type="text" inputMode="numeric" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: digits(e.target.value) })} className={inputCls} /></Field>
              </div>
              <Field label="Size / type"><input type="text" value={form.kind} placeholder="Bag · Medium, Zipper cover…" onChange={(e) => setForm({ ...form, kind: e.target.value })} className={inputCls} /></Field>
              <Field label="Photos">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="block w-full text-sm"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    setBusy(true);
                    api.workAdminUploadLaundrySupplyPhoto(file)
                      .then((r) => setForm((f) => ({ ...f, images: [f.images, r.url].filter(Boolean).join("\n") })))
                      .catch((err) => setError?.(String(err)))
                      .finally(() => setBusy(false));
                  }}
                />
                <p className="mt-1 text-xs text-ink-500">Upload a photo, or paste https URLs below (first is the cover).</p>
              </Field>
              <Field label="Photo URLs (one per line, first is the cover)"><textarea rows={3} value={form.images} onChange={(e) => setForm({ ...form, images: e.target.value })} className={inputCls} /></Field>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">Active (shown in the app)</span>
                <Switch checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--border-faint)] pt-3">
              <button type="button" onClick={() => setEditing(null)} className="rounded-xl px-4 py-2 text-xs font-semibold text-ink-500 hover:text-ink">Cancel</button>
              <button type="button" onClick={() => void save()} disabled={busy || form.title.trim().length < 2} className="rounded-xl bg-gold px-4 py-2 text-xs font-bold text-ink">{busy ? "Saving..." : "Save product"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
