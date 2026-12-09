"use client";
/* eslint-disable @next/next/no-img-element -- private menu photo blobs */
import type { MenuItem } from "@peebee/shared";
import { ArrowDown, ArrowUp, Award, Plus, UtensilsCrossed, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../lib/api";
import { Modal } from "./Modal";
import "./venue-showcase.css";

/** Most signature dishes a venue can pick (the API enforces the same limit). */
export const MAX_SIGNATURE = 12;
const money = (value: number) => `UGX ${value.toLocaleString("en-UG")}`;

/** The venue's signature dishes, in display order. */
export function signatureList(items: MenuItem[]): MenuItem[] {
  return items.filter((item) => item.signature_rank != null).sort((a, b) => (a.signature_rank ?? 0) - (b.signature_rank ?? 0));
}

function Thumb({ item }: { item: MenuItem }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!item.photo_key) return;
    let live = true, objectUrl: string | undefined;
    api.menuItemPhotoBlob(item.id).then((blob) => { if (!live || !blob.type.startsWith("image/")) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }).catch(() => {});
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [item.id, item.photo_key]);
  return <span className="sig-thumb">{url ? <img src={url} alt="" /> : <UtensilsCrossed size={20} aria-hidden />}</span>;
}

/** Bottom sheet: every dish with a toggle. On = in the signature list (added at the end). */
function PickSheet({ items, chosen, onClose, onSave }: { items: MenuItem[]; chosen: string[]; onClose: () => void; onSave: (ids: string[]) => Promise<void> }) {
  const [ids, setIds] = useState(chosen);
  const [busy, setBusy] = useState(false);
  const full = ids.length >= MAX_SIGNATURE;
  return (
    <Modal title="Signature dishes" onClose={() => { if (!busy) onClose(); }}>
      <div className="space-y-2 pb-24">
        <p className="text-right text-base font-bold tabular-nums text-ink-500">{ids.length} / {MAX_SIGNATURE}</p>
        {items.map((item) => {
          const on = ids.includes(item.id);
          return (
            <button key={item.id} type="button" role="switch" aria-checked={on} disabled={busy || (!on && full)} onClick={() => setIds(on ? ids.filter((id) => id !== item.id) : [...ids, item.id])} className="sig-pick">
              <Thumb item={item} />
              <span className="min-w-0 flex-1 text-left"><b className="block truncate">{item.name}</b><small className="text-ink-500">{money(item.price)}{item.available ? "" : " · Sold out"}</small></span>
              <span className="sig-toggle" aria-hidden><span /></span>
            </button>
          );
        })}
      </div>
      <div className="sig-sheet-actions">
        <button type="button" disabled={busy} onClick={onClose} className="min-h-14 rounded-full border border-[var(--border-faint)] text-lg font-bold">Cancel</button>
        <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await onSave(ids); } finally { setBusy(false); } }} className="min-h-14 rounded-full bg-gold text-lg font-bold text-ink-gold disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
      </div>
    </Modal>
  );
}

/**
 * Built-in "Signature dishes" section of the menu: always first, can't be deleted.
 * These dishes lead the Signature Dishes row on the customer app's venue home.
 * Reorder with the arrows, remove with ×, add from the sheet.
 */
export function SignatureDishes({ items, onChanged }: { items: MenuItem[]; onChanged: (message: string) => Promise<void> }) {
  const list = signatureList(items);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  async function save(ids: string[], message: string) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(null);
    try { await api.setSignatureDishes(ids); await onChanged(message); setPicking(false); }
    catch (err) { setError(errorMessage(err)); }
    finally { locked.current = false; setBusy(false); }
  }
  const ids = list.map((item) => item.id);
  const move = (index: number, by: -1 | 1) => { const next = [...ids]; [next[index], next[index + by]] = [next[index + by], next[index]]; void save(next, "Signature order saved."); };

  return (
    <section className="sig-panel" aria-labelledby="sig-title">
      <div className="sig-head">
        <h2 id="sig-title"><Award size={22} aria-hidden />Signature dishes</h2>
        <span className="sig-count">{list.length} / {MAX_SIGNATURE}</span>
      </div>
      {list.length > 0 && (
        <ol className="sig-list">
          {list.map((item, index) => (
            <li key={item.id} className="sig-row">
              <span className="sig-rank">{index + 1}</span>
              <Thumb item={item} />
              <span className="min-w-0 flex-1"><b className="block truncate">{item.name}</b><small>{money(item.price)}{item.available ? "" : " · Sold out"}</small></span>
              <span className="sig-actions">
                <button type="button" aria-label={`Move ${item.name} up`} disabled={busy || index === 0} onClick={() => move(index, -1)}><ArrowUp size={18} aria-hidden /></button>
                <button type="button" aria-label={`Move ${item.name} down`} disabled={busy || index === list.length - 1} onClick={() => move(index, 1)}><ArrowDown size={18} aria-hidden /></button>
                <button type="button" aria-label={`Remove ${item.name} from signature dishes`} disabled={busy} onClick={() => void save(ids.filter((id) => id !== item.id), `${item.name} removed from signature dishes.`)}><X size={18} aria-hidden /></button>
              </span>
            </li>
          ))}
        </ol>
      )}
      <button type="button" className="sig-add" disabled={busy || items.length === 0} onClick={() => setPicking(true)}><Plus size={22} aria-hidden />{list.length ? "Add or remove" : "Choose signature dishes"}</button>
      {error && <p role="alert" className="sig-error">{error}</p>}
      {picking && <PickSheet items={items} chosen={ids} onClose={() => setPicking(false)} onSave={(next) => save(next, "Signature dishes saved.")} />}
    </section>
  );
}
