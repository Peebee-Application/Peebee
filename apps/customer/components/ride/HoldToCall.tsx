"use client";

import { isPracticeMode } from "@peebee/shared";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { Phone } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

const HOLD_MS = 1200;

/**
 * Press and hold to dial the emergency number — a deliberate gesture so a
 * pocket tap or a slip of the thumb can't place an emergency call. Works with
 * touch, mouse and keyboard (hold Space/Enter). A short tap explains itself.
 */
const openDialler = (number: string) => { window.location.href = `tel:${number}`; };

export function HoldToCall({ number, fill = false, dial = openDialler }: { number: string; /** Injectable for QA; never invoke a device dialler in tests. */ dial?: (number: string) => void; /** Stretch to the width of a narrow card; the touch target stays full size. */ fill?: boolean }) {
  const simulated = isCustomerUiPractice() || isPracticeMode();
  const [completed, setCompleted] = useState(false);
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);
  const timer = useRef<number | null>(null);
  const started = useRef(0);
  const hintId = useId();

  const clear = () => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => {
    const interrupt = () => { clear(); setHolding(false); };
    window.addEventListener("blur", interrupt);
    document.addEventListener("visibilitychange", interrupt);
    return () => {
      clear();
      window.removeEventListener("blur", interrupt);
      document.removeEventListener("visibilitychange", interrupt);
    };
  }, []);

  function start() {
    if (timer.current != null) return;
    started.current = Date.now();
    setHolding(true);
    setHint(false);
    setCompleted(false);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setHolding(false);
      if ("vibrate" in navigator) navigator.vibrate?.(30);
      // Check again at completion: Practice may have started during the hold.
      if (simulated || isCustomerUiPractice() || isPracticeMode()) setCompleted(true);
      else dial(number);
    }, HOLD_MS);
  }
  function cancel() {
    if (timer.current == null) return;
    clear();
    setHolding(false);
    if (Date.now() - started.current < HOLD_MS) setHint(true);
  }

  return (
    <div className={`flex flex-col gap-1 ${fill ? "items-stretch" : "items-end"}`}>
      <button
        type="button"
        aria-describedby={hintId}
        onPointerDown={(e) => { e.preventDefault(); if (e.button === 0) start(); }}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); start(); } }}
        onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") cancel(); }}
        onBlur={cancel}
        className={`ride-hold relative flex min-h-11 select-none items-center gap-2 overflow-hidden rounded-2xl text-sm font-bold text-white touch-none ${fill ? "justify-center px-3" : "px-4"} ${holding ? "is-holding" : ""}`}
        style={{ ["--hold-ms" as string]: `${HOLD_MS}ms` }}
      >
        <Phone className="h-4 w-4 shrink-0" strokeWidth={2.4} aria-hidden />
        <span className="whitespace-nowrap">{simulated ? "Practice · simulate call" : `Hold · call ${number}`}</span>
        <span aria-hidden className="ride-hold__bar" />
      </button>
      <span id={hintId} role="status" className={`text-[11px] font-semibold ${hint || completed || simulated ? "text-[rgb(var(--ride-red))]" : "sr-only"}`}>
        {completed ? "Simulated emergency call complete. No call was placed." : simulated ? (holding ? "Keep holding to simulate" : "Practice only. Hold to simulate; no call will be placed.") : hint ? "Press and hold to call" : holding ? "Keep holding to call" : `Press and hold for about a second to call ${number}`}
      </span>
    </div>
  );
}

/** The ambulance card keeps its one-tap emergency access in live mode. */
export function EmergencyCallLink({ number }: { number: string }) {
  const simulated = isCustomerUiPractice() || isPracticeMode();
  const [completed, setCompleted] = useState(false);
  return <div>
    <a href={simulated ? undefined : `tel:${number}`} role={simulated ? "button" : undefined} tabIndex={0}
      onClick={(event) => {
        if (simulated || isCustomerUiPractice() || isPracticeMode()) { event.preventDefault(); setCompleted(true); }
      }}
      onKeyDown={(event) => {
        if (simulated && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setCompleted(true); }
      }}
      className="inline-flex min-h-11 items-center rounded-full border border-[var(--border-faint)] px-4 text-sm font-bold text-ink">
      {simulated ? "Practice · simulate emergency call" : `Call ${number}`}
    </a>
    {simulated && <p role="status" className="text-xs text-ink-500">{completed ? "Simulated emergency call complete. No call was placed." : "Practice only. No call will be placed."}</p>}
  </div>;
}
