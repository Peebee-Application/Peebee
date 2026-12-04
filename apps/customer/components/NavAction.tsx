"use client";

import { ArrowRight, ChevronsRight, Loader2, ShoppingBag } from "lucide-react";
import { useRef, useState } from "react";
import { useHomeMenu } from "../lib/home-menu";
import type { NavPrimaryAction } from "../lib/nav-primary-action";

function formatMeta(parts: Array<string | undefined | null>): string | null {
  const unique: string[] = [];
  for (const part of parts) {
    const trimmed = part?.trim();
    if (!trimmed) continue;
    if (!unique.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) {
      unique.push(trimmed);
    }
  }
  return unique.length > 0 ? unique.join(" · ") : null;
}

/** One action surface for every page; the page retains validation, payment and retry ownership. */
export function NavAction({ action }: { action: NavPrimaryAction }) {
  const Icon = action.icon;
  const meta = formatMeta([action.sublabel, action.detail]);
  return action.confirmation ? <NavConfirmation action={action} /> : <button
    type="button" className="customer-nav-action customer-nav-swap" onClick={action.onClick}
    disabled={action.disabled || action.busy} aria-busy={action.busy || undefined}
    aria-label={[action.label, action.sublabel, action.detail].filter(Boolean).join(", ")}>
    <span className="customer-nav-action-main">
      {Icon ? <Icon aria-hidden /> : action.tone === "cart" ? <ShoppingBag aria-hidden /> : null}
      <span className="customer-nav-action-label">
        <strong>{action.label}</strong>
        {meta && <span className="customer-nav-action-meta">{meta}</span>}
      </span>
    </span>
    <span className="customer-nav-action-arrow" aria-hidden>
      {action.busy ? <Loader2 className="animate-spin" /> : <ArrowRight />}
    </span>
  </button>;
}

function NavConfirmation({ action }: { action: NavPrimaryAction }) {
  const threshold = useHomeMenu().navigation.confirmPercent / 100;
  const label = action.confirmationLabel ?? (/^(slide|swipe)\b/i.test(action.label) ? action.label : /^pay\b/i.test(action.label) ? "Slide to pay" : "Slide to confirm");
  const fallbackLabel = label !== action.label && !/^pay$/i.test(action.label.trim()) ? action.label : undefined;
  const detail = formatMeta([action.detail, action.sublabel]) ?? fallbackLabel ?? null;
  const gesture = useRef<{ id: number; start: number; distance: number; max: number } | null>(null);
  const lock = useRef(false);
  const [distance, setDistance] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const blocked = action.disabled || action.busy || submitting;
  const processing = !!action.busy || submitting;
  const reset = () => { gesture.current = null; if (!lock.current) setDistance(0); };
  const confirm = async () => {
    if (blocked || lock.current) return;
    lock.current = true;
    setSubmitting(true);
    try { await action.onClick(); }
    catch { /* The page shows its own validation/payment error. Never announce success here. */ }
    finally { lock.current = false; setSubmitting(false); reset(); }
  };
  return <button type="button" className="customer-nav-confirm customer-nav-swap" disabled={blocked}
    aria-label={`Slide to confirm: ${[action.label, action.sublabel, action.detail].filter(Boolean).join(", ")}. Keyboard: press Enter or Space to confirm.`}
    aria-busy={processing || undefined} data-processing={processing || undefined}
    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void confirm(); } }}
    onClick={(e) => { if (e.detail === 0) void confirm(); }}
    onPointerDown={(e) => {
      if (blocked || !e.isPrimary || e.button !== 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      // A deliberate gesture starts on the handle; tapping the far end never pays.
      if (e.clientX - rect.left > 62) return;
      gesture.current = { id: e.pointerId, start: e.clientX, distance: 0, max: Math.max(0, rect.width - 62) };
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={(e) => {
      const g = gesture.current;
      if (!g || g.id !== e.pointerId) return;
      g.distance = Math.max(0, Math.min(g.max, e.clientX - g.start));
      setDistance(g.distance);
    }}
    onPointerUp={(e) => {
      const g = gesture.current;
      const commit = g && g.id === e.pointerId && g.max > 0 && g.distance >= g.max * threshold;
      gesture.current = null;
      if (commit) { setDistance(g.distance); void confirm(); }
      else reset();
    }}
    onPointerCancel={reset} onLostPointerCapture={reset}>
    <span className="customer-nav-confirm-label" aria-hidden style={{ clipPath: processing ? "inset(0 0 0 100%)" : `inset(0 0 0 ${distance + 58}px)` }}><strong>{label}</strong>{detail && <small>{detail}</small>}</span>
    <span className="customer-nav-confirm-progress" aria-hidden style={{ clipPath: processing ? undefined : `inset(0 calc(100% - ${distance + 4}px) 0 0)` }}><strong>Processing…</strong></span>
    <span className="customer-nav-confirm-thumb" aria-hidden style={processing ? { left: "calc(100% - 58px)" } : { transform: `translateX(${distance}px)` }}>
      <ChevronsRight />{processing && <Loader2 className="customer-nav-confirm-spinner animate-spin" />}
    </span>
    <span className="sr-only" role="status">{processing ? "Processing..." : ""}</span>
  </button>;
}
