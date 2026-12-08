"use client";

import { ArrowRight, LocateFixed, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { deliveryEstimate, nearestStop, radiusValueText, ugx } from "../../lib/eat-home";
import { homeFont } from "../home/home-font";

const DeliveryRadiusMap = dynamic(() => import("./DeliveryRadiusMap"), { ssr: false, loading: () => <div className="fd-map-wait" aria-hidden /> });

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/** Snapping distance slider: a gold-filled track and a large handle, no labels. Arrow keys, Home/End, tap or drag. */
function StopSlider({ value, stops, disabled, valueText, onChange }: {
  value: number; stops: readonly number[]; disabled: boolean; valueText: string; onChange: (km: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const min = stops[0];
  const max = stops[stops.length - 1];
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const pick = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return;
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    const next = nearestStop(min + f * (max - min), stops);
    if (next !== value) onChange(next);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const i = Math.max(0, stops.indexOf(value));
    const to: Record<string, number> = {
      ArrowRight: Math.min(stops.length - 1, i + 1), ArrowUp: Math.min(stops.length - 1, i + 1), PageUp: Math.min(stops.length - 1, i + 1),
      ArrowLeft: Math.max(0, i - 1), ArrowDown: Math.max(0, i - 1), PageDown: Math.max(0, i - 1), Home: 0, End: stops.length - 1,
    };
    if (!(e.key in to)) return;
    e.preventDefault();
    if (stops[to[e.key]] !== value) onChange(stops[to[e.key]]);
  };
  const end = () => { dragging.current = false; };
  return (
    <div
      ref={ref}
      className="fd-slider"
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Delivery distance"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      aria-disabled={disabled || undefined}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        dragging.current = true;
        pick(e.clientX);
      }}
      onPointerMove={(e) => { if (dragging.current) pick(e.clientX); }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span className="fd-trk" aria-hidden><span className="fd-fill" style={{ width: `${pct}%` }} /></span>
      <span className="fd-hnd" style={{ left: `${pct}%` }} aria-hidden />
    </div>
  );
}

/**
 * Eat home "Within N km" sheet: a map centred on the customer with the radius drawn as a gold circle, the distance and an
 * estimated delivery fee, and a snapping slider. "Show food" applies the distance; close, the backdrop, Esc or dragging the
 * sheet down leave it as it was. Mount only while open so each opening starts from the applied distance.
 */
export function DeliveryDistanceSheet({ km, stops, coords, located, ratePerKm, minimumFee, onApply, onClose, onLocate }: {
  km: number;
  stops: readonly number[];
  coords: { lat: number; lng: number } | null;
  located: boolean;
  ratePerKm: number | null;
  minimumFee: number | null;
  onApply: (km: number) => void;
  onClose: () => void;
  onLocate: () => void;
}) {
  const [draft, setDraft] = useState(() => nearestStop(km, stops));
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ y: number; t: number } | null>(null);
  const canPick = located && !!coords;
  const fee = deliveryEstimate(draft, ratePerKm, minimumFee);

  // Esc, focus trap, no page scroll behind, focus back to the "Within" button after.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // The slider first (arrow keys work straight away), else "Use my location", else Close.
    const raf = requestAnimationFrame(() => {
      const el = sheetRef.current;
      (el?.querySelector<HTMLElement>(".fd-slider[tabindex='0']") ?? el?.querySelector<HTMLElement>(".fd-unset button") ?? el?.querySelector<HTMLElement>(".fd-close"))?.focus();
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key !== "Tab" || !sheetRef.current) return;
      const items = Array.from(sheetRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !sheetRef.current.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; previous?.focus?.(); };
  }, [onClose]);

  // Drag the handle or title row down to dismiss.
  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    start.current = { y: e.clientY, t: performance.now() };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!start.current) return;
    const dy = e.clientY - start.current.y;
    if (!dragging && Math.abs(dy) < 6) return;
    if (!dragging) { setDragging(true); e.currentTarget.setPointerCapture?.(e.pointerId); }
    setDrag(Math.max(0, dy));
  };
  const onPointerUp = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const s = start.current;
    start.current = null;
    if (!s || !dragging) return;
    const dy = e.clientY - s.y;
    const fast = dy / Math.max(1, performance.now() - s.t) > 0.6;
    setDragging(false);
    setDrag(0);
    if (dy > 90 || (fast && dy > 20)) onClose();
  }, [dragging, onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className={`fd-root ${homeFont.className}`}>
      <div className="fd-dim" onClick={onClose} aria-hidden />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fd-title"
        className={`fd-sheet${dragging ? " is-dragging" : ""}`}
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
      >
        <div className="fd-drag" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <span className="fd-grab" aria-hidden><i /></span>
          <div className="fd-top">
            <h2 id="fd-title">Delivery distance</h2>
            <button type="button" className="fd-close" onClick={onClose} aria-label="Close">
              <X size={20} strokeWidth={2} aria-hidden />
            </button>
          </div>
        </div>

        <div className="fd-map">
          {canPick ? (
            <DeliveryRadiusMap lat={coords!.lat} lng={coords!.lng} km={draft} />
          ) : (
            <div className="fd-unset" role="status">
              <LocateFixed aria-hidden />
              <b>Set your location</b>
              <p>Set your location to filter by distance.</p>
              <button type="button" onClick={onLocate}>Use my location</button>
            </div>
          )}
        </div>

        <div className={`fd-read${canPick ? "" : " is-off"}`}>
          <div className="fd-km">{draft}<small>km</small></div>
          {fee != null && (
            <div className="fd-fee">
              <span>Est. delivery</span>
              <b><small>UGX</small>{ugx(fee)}</b>
            </div>
          )}
        </div>

        <StopSlider value={draft} stops={stops} disabled={!canPick} valueText={radiusValueText(draft, fee)} onChange={setDraft} />

        <button type="button" className="fd-go" disabled={!canPick} onClick={() => onApply(draft)}>
          Show food <ArrowRight size={20} strokeWidth={2.4} aria-hidden />
        </button>
      </div>
    </div>,
    document.body,
  );
}
