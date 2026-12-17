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
 * Attach to stream: one full-width bottom sheet used from Go live (before and during the live) and from a video post.
 * Search, filter by kind, tap up to the admin's limit (gold border shows what is picked), then attach.
 */
export function AttachPicker({ open, onClose, value, max: maxProp, onAttach }: {
  open: boolean;
  onClose: () => void;
  value: AttachedItem[];
  /** The admin's limit; read from the server's answer when not given. */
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

  // Start from what is attached now each time the sheet opens.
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
    <div className="fixed inset-0 z-[90] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Attach to stream" data-testid="attach-picker">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/50 backdrop-blur-[3px]" />
      <div className="relative flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-[rgb(var(--surface-card))] text-ink shadow-[0_-12px_40px_rgba(0,0,0,0.25)]">
        <div className="flex justify-center pb-1.5 pt-2.5"><span className="h-1.5 w-10 rounded-full bg-[rgb(var(--color-ink-500)/0.3)]" aria-hidden /></div>
        <div className="flex items-center gap-3 px-5 pb-3 pt-1">
          <Paperclip className="h-5 w-5 shrink-0 text-gold" aria-hidden />
          <h2 className="min-w-0 flex-1 truncate text-[20px] font-extrabold leading-tight">Attach to stream</h2>
          <span className="shrink-0 rounded-full bg-gold/15 px-3 py-1 text-[13px] font-extrabold tabular-nums text-ink" data-testid="attach-count" aria-live="polite">{picked.length} of {max}</span>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[rgb(var(--surface-muted))] text-ink-500"><X className="h-[18px] w-[18px]" aria-hidden /></button>
        </div>

        <label className="mx-5 flex h-[52px] items-center gap-2.5 rounded-[18px] bg-[rgb(var(--surface-muted))] px-4 text-ink-500">
          <Search className="h-5 w-5 shrink-0" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search items, food, Clarion…" aria-label="Search items"
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-500" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="grid h-7 w-7 place-items-center rounded-full"><X className="h-4 w-4" aria-hidden /></button>}
        </label>

        <div className="grid grid-cols-[0.72fr_1.2fr_0.86fr_1.12fr_1.04fr] gap-1.5 px-5 pb-1 pt-3" role="tablist" aria-label="Kinds of items">
          {FILTERS.map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
              className={`flex h-[38px] min-w-0 items-center justify-center rounded-full border-2 px-1.5 text-[13.5px] font-bold transition ${filter === f ? "border-gold bg-gold/10 text-ink" : "border-[rgb(var(--color-ink-500)/0.18)] text-ink"}`}>
              <span className="truncate">{ATTACHMENT_CATEGORY_LABELS[f]}</span>
            </button>
          ))}
        </div>

        <div className="min-h-[200px] flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-5 pb-4 pt-2.5" data-testid="attach-list">
          {items === null ? (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-ink-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading</p>
          ) : items.length === 0 ? (
            <p className="py-10 text-center text-sm font-semibold text-ink-500">Nothing found</p>
          ) : items.map((item) => {
            const on = pickedKeys.has(key(item));
            const blocked = !on && full && max > 1;
            const Cta = attachmentCtaIcon(item);
            return (
              <button key={key(item)} type="button" aria-pressed={on} aria-disabled={blocked} onClick={() => { if (!blocked) toggle(item); }} data-testid="attach-row"
                className={`flex w-full items-center gap-3 rounded-[20px] border-2 p-2 pr-2.5 text-left transition active:scale-[0.99] ${on ? "border-gold bg-gold/10" : "border-[rgb(var(--color-ink-500)/0.12)] bg-[rgb(var(--surface-card))]"} ${blocked ? "opacity-45" : ""}`}>
                <AttachmentThumb item={item} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="line-clamp-2 text-[15px] font-bold leading-tight text-ink">{item.title}</span>
                  <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[12.5px] text-ink-500">
                    <span className="min-w-0 shrink truncate">{item.kindLabel}</span>
                    <span className="shrink-0 opacity-60" aria-hidden>·</span>
                    <span className="min-w-0 shrink-[0.5] truncate font-semibold">{item.subtitle}</span>
                  </span>
                </span>
                <span className="flex h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-gold/15 px-3 text-[13px] font-extrabold text-ink" data-testid="attach-cta">
                  <Cta className="h-3.5 w-3.5 text-gold" strokeWidth={2.4} aria-hidden />{item.ctaLabel}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 border-t border-[rgb(var(--color-ink-500)/0.12)] bg-[rgb(var(--surface-card))] px-5 pt-3" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
          <div className="flex min-w-0 flex-1 items-center">
            {picked.length > 0 ? (
              <span className="flex -space-x-3">
                {picked.slice(0, 4).map((p) => <AttachmentThumb key={key(p)} item={p} size={44} className="ring-2 ring-[rgb(var(--surface-card))]" />)}
              </span>
            ) : error ? null : <span className="text-[13px] font-semibold text-ink-500">Up to {max}</span>}
            {error && <p role="alert" className="ml-2 line-clamp-2 min-w-0 text-[12.5px] font-semibold text-red-600">{error}</p>}
          </div>
          <button type="button" onClick={() => void attach()} disabled={busy || (!changed && picked.length > 0) || (picked.length === 0 && value.length === 0)} data-testid="attach-submit"
            className="flex h-[52px] shrink-0 items-center gap-2 rounded-full bg-gold px-6 text-[16px] font-extrabold text-ink-gold transition active:scale-95 disabled:opacity-50">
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
      className={`flex min-h-14 w-full items-center gap-3 rounded-[18px] px-4 text-left ${dark ? "bg-black/50 text-white backdrop-blur-md" : "bg-[rgb(var(--surface-muted))] text-ink"}`}>
      <Paperclip className="h-5 w-5 shrink-0 text-gold" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-[15px] font-bold">Attach to stream</span>
      {items.length ? (
        <span className="flex shrink-0 -space-x-2">{items.slice(0, 3).map((i) => <AttachmentThumb key={`${i.itemType}:${i.itemId}`} item={i} size={32} className={dark ? "ring-2 ring-black/60" : "ring-2 ring-[rgb(var(--surface-muted))]"} />)}</span>
      ) : <span className={`shrink-0 text-sm font-medium ${dark ? "text-white/70" : "text-ink-500"}`}>None</span>}
    </button>
  );
}
