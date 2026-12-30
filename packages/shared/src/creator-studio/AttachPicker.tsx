"use client";

import type { AttachedItem, AttachmentCategory, AttachmentItemType, AttachmentRef } from "../index.js";
import { ATTACHMENT_CATEGORY_LABELS } from "../stream-attachments.js";
import { HandHeart, Loader2, Paperclip, PenLine, Search, ShoppingBag, ShoppingCart, Users, UtensilsCrossed, Wrench, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { useStudio } from "./runtime.js";

const FILTERS: Array<AttachmentCategory | "all"> = ["all", "products", "food", "services", "clarion"];

const TYPE_ICON: Record<AttachmentItemType, typeof ShoppingBag> = {
  product: ShoppingBag, dish: UtensilsCrossed, service: Wrench, campaign: HandHeart, project: HandHeart, petition: PenLine, group: Users, circle: Users,
};

/** The icon beside a button label: a cart for "Add to cart", otherwise the item type's own. */
export function attachmentCtaIcon(item: Pick<AttachedItem, "itemType" | "ctaLabel">) {
  return item.itemType === "product" && item.ctaLabel === "Add to cart" ? ShoppingCart : TYPE_ICON[item.itemType];
}

export const toAttachmentRefs = (items: AttachedItem[]): AttachmentRef[] => items.map((i) => ({ type: i.itemType, id: i.itemId }));

/** Picture for an item, or its type's icon on a soft chip when there is none (or it fails to load). */
export function AttachmentThumb({ item, size = 56, className = "" }: { item: Pick<AttachedItem, "imageUrl" | "itemType" | "title">; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const Icon = TYPE_ICON[item.itemType];
  const radius = Math.round(size / 4);
  if (item.imageUrl && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={item.imageUrl} alt="" onError={() => setBroken(true)} className={`shrink-0 object-cover ${className}`} style={{ width: size, height: size, borderRadius: radius }} />;
  }
  return (
    <span className={`grid shrink-0 place-items-center bg-gold/15 text-gold ${className}`} style={{ width: size, height: size, borderRadius: radius }} aria-hidden>
      <Icon style={{ width: size * 0.42, height: size * 0.42 }} />
    </span>
  );
}

/**
 * Attach to stream (Screen 13): bottom sheet with category pills, search box, selectable item cards, and attach button.
 */
export function AttachPicker({ open, onClose, value, max: maxProp, onAttach }: {
  open: boolean;
  onClose: () => void;
  value: AttachedItem[];
  max?: number;
  onAttach: (items: AttachedItem[]) => Promise<void> | void;
}) {
  const { api } = useStudio();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AttachmentCategory | "all">("all");
  const [items, setItems] = useState<AttachedItem[] | null>(null);
  const [serverMax, setServerMax] = useState<number | null>(null);
  const [picked, setPicked] = useState<AttachedItem[]>(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => { if (open) { setPicked(value); setError(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const n = ++seq.current;
    const t = setTimeout(() => {
      api.attachables({ q: query.trim() || undefined, category: filter })
        .then((r) => { if (n !== seq.current) return; setItems(r.items); setServerMax(r.rules?.maxStreamAttachments ?? null); })
        .catch((e) => { if (n === seq.current) { setItems([]); setError(errorMessage(e)); } });
    }, query ? 250 : 0);
    return () => clearTimeout(t);
  }, [open, query, filter, api]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const max = Math.max(1, maxProp ?? serverMax ?? 2);
  const key = (i: Pick<AttachedItem, "itemType" | "itemId">) => `${i.itemType}:${i.itemId}`;
  const pickedKeys = useMemo(() => new Set(picked.map(key)), [picked]);
  const full = picked.length >= max;

  function toggle(item: AttachedItem) {
    setError(null);
    setPicked((prev) => {
      if (prev.some((p) => key(p) === key(item))) return prev.filter((p) => key(p) !== key(item));
      if (max === 1) return [item];
      return prev.length >= max ? prev : [...prev, item];
    });
  }

  async function attach() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onAttach(picked);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!open || typeof document === "undefined") return null;
  const changed = picked.length !== value.length || picked.some((p, i) => key(p) !== key(value[i] ?? { itemType: "product", itemId: "" }));
  const label = picked.length === 0 ? (value.length ? "Remove items" : "Attach item") : picked.length === 1 ? "Attach item" : `Attach ${picked.length} items`;

  return createPortal(
    <div className="cs-overlay" role="dialog" aria-modal="true" aria-label="Attach to stream" data-testid="attach-picker">
      <button type="button" aria-label="Close" onClick={onClose} className="cs-overlay-bg" />
      <div className="cs-sheet">
        <div className="cs-sheet-handle" aria-hidden><span /></div>
        <div className="cs-sheet-head">
          <h2>Attach to stream</h2>
          <span className="cs-pill" data-testid="attach-count" aria-live="polite">{picked.length} of {max}</span>
          <button type="button" onClick={onClose} aria-label="Close" className="cs-sheet-x"><X aria-hidden /></button>
        </div>

        <div className="space-y-3 px-[18px] pb-2">
          <div className="cs-pills-row filter-bar" role="tablist" aria-label="Kinds of items">
            {FILTERS.map((f) => (
              <button key={f} type="button" role="tab" aria-selected={filter === f} data-active={filter === f ? "true" : undefined} onClick={() => setFilter(f)}
                className={filter === f ? "cs-pill-tab is-on" : "cs-pill-tab"}>
                {ATTACHMENT_CATEGORY_LABELS[f]}
              </button>
            ))}
          </div>

          <label className="cs-box field-box">
            <span className="cs-pre" aria-hidden><Search /></span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your items" aria-label="Search items" />
            {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="cs-suf text-ink-500"><X className="h-4 w-4" aria-hidden /></button>}
          </label>
        </div>

        <div className="min-h-[200px] flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-[18px] pb-4 pt-2" data-testid="attach-list">
          {items === null ? (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-ink-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading…</p>
          ) : items.length === 0 ? (
            <p className="py-10 text-center text-sm font-semibold text-ink-500">Nothing found</p>
          ) : items.map((item) => {
            const on = pickedKeys.has(key(item));
            const blocked = !on && full && max > 1;
            return (
              <button key={key(item)} type="button" aria-pressed={on} aria-disabled={blocked} onClick={() => { if (!blocked) toggle(item); }} data-testid="attach-row"
                className={`flex w-full items-center gap-3 rounded-[20px] border-[1.5px] p-2.5 text-left transition active:scale-[0.99] ${on ? "border-gold bg-gold/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-[var(--shadow-card)]"} ${blocked ? "opacity-45" : ""}`}>
                <AttachmentThumb item={item} size={52} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[15px] font-bold leading-tight text-ink">{item.title}</span>
                  <span className="mt-0.5 truncate text-[12.5px] text-ink-500">{item.subtitle || item.kindLabel}</span>
                </span>
                <span className="shrink-0 rounded-full bg-gold/15 px-3 py-1 text-[12.5px] font-extrabold text-ink" data-testid="attach-cta">
                  {item.ctaLabel}
                </span>
              </button>
            );
          })}
        </div>

        <div className="cs-sheet-foot space-y-2">
          {error && <p role="alert" className="text-center text-[12.5px] font-semibold text-red-600">{error}</p>}
          <button type="button" onClick={() => void attach()} disabled={busy || (!changed && picked.length > 0) || (picked.length === 0 && value.length === 0)} data-testid="attach-submit"
            className="cs-btn cs-btn--gold cs-full">
            {busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden /> : <Paperclip className="h-[18px] w-[18px]" strokeWidth={2.4} aria-hidden />}
            {label}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** The "Attach to stream" row on a form: what is attached now, tap to change. */
export function AttachRow({ items, onOpen, dark = false }: { items: AttachedItem[]; onOpen: () => void; dark?: boolean }) {
  return (
    <button type="button" onClick={onOpen} data-testid="attach-open"
      className={`flex min-h-[60px] w-full items-center gap-3 rounded-[20px] border px-3.5 text-left ${dark ? "border-white/15 bg-black/50 text-white backdrop-blur-md" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink shadow-[var(--shadow-card)]"}`}>
      <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-gold/15 text-gold">
        <Paperclip className="h-5 w-5" aria-hidden />
        {items.length > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1 text-[11px] font-extrabold text-ink-gold">{items.length}</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold">Attach to stream</span>
        <span className={`block truncate text-[12.5px] ${dark ? "text-white/70" : "text-ink-500"}`}>
          {items.length ? items.map((i) => i.title).join(", ") : "Products, food, services, causes"}
        </span>
      </span>
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[rgb(var(--surface-muted))] text-ink-500" aria-hidden>›</span>
    </button>
  );
}
