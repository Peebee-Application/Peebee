"use client";

import { isPracticeMode } from "@peebee/shared";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { Phone } from "lucide-react";
import { useLayoutEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { emergencyCallTarget, requestEmergencyDial } from "../../lib/emergency-call";

const subscribe = () => () => {};
const inPractice = () => isCustomerUiPractice() || isPracticeMode();

const HOLD_MS = 1200;

/**
 * Press and hold to dial the emergency number — a deliberate gesture so a
 * pocket tap or a slip of the thumb can't place an emergency call. Works with
 * touch, mouse and keyboard (hold Space/Enter). A short tap explains itself.
 */
const openDialler = (number: string) => { window.location.href = `tel:${number}`; };

export function HoldToCall({ number, fill = false, dial = openDialler }: { number: string; /** Injectable for QA; never invoke a device dialler in tests. */ dial?: (number: string) => void; /** Stretch to the width of a narrow card; the touch target stays full size. */ fill?: boolean }) {
  const simulated = useSyncExternalStore(subscribe, inPractice, () => false);
  const [completed, setCompleted] = useState(false);
  const [holdingNumber, setHoldingNumber] = useState<string | null>(null);
  const holding = holdingNumber === number;
  const [hint, setHint] = useState(false);
  const [confirmationNumber, setConfirmationNumber] = useState<string | null>(null);
  const confirmation = useRef<string | null>(null);
  const timer = useRef<number | null>(null);
  const started = useRef(0);
  const hintId = useId();
  const confirmationId = useId();
  const [lastNumber, setLastNumber] = useState(number);
  if (lastNumber !== number) {
    setLastNumber(number);
    setConfirmationNumber(null);
    setHoldingNumber(null);
  }
  const confirming = confirmationNumber === number;

  const clear = () => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useLayoutEffect(() => {
    const interrupt = () => { clear(); setHoldingNumber(null); confirmation.current = null; setConfirmationNumber(null); };
    window.addEventListener("blur", interrupt);
    document.addEventListener("visibilitychange", interrupt);
    return () => {
      clear();
      confirmation.current = null;
      window.removeEventListener("blur", interrupt);
      document.removeEventListener("visibilitychange", interrupt);
    };
  }, [number]);

  function finishCall() {
    // Recheck the current mode at the deliberate confirmation, not only at render.
    if (simulated || inPractice()) setCompleted(true);
    else requestEmergencyDial(number, false, (target) => {
      if ("vibrate" in navigator) navigator.vibrate?.(30);
      dial(target.slice(4));
    });
  }

  function openConfirmation() {
    if (holding || (!inPractice() && !emergencyCallTarget(number, false))) return;
    confirmation.current = number;
    setConfirmationNumber(number);
    setCompleted(false);
  }

  function closeConfirmation() {
    confirmation.current = null;
    setConfirmationNumber(null);
  }

  function confirmCall() {
    if (confirmation.current !== number || holding) return;
    closeConfirmation();
    finishCall();
  }

  function start() {
    if ((!inPractice() && !emergencyCallTarget(number, false)) || timer.current != null) return;
    closeConfirmation();
    started.current = Date.now();
    setHoldingNumber(number);
    setHint(false);
    setCompleted(false);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setHoldingNumber(null);
      finishCall();
    }, HOLD_MS);
  }
  function cancel() {
    if (timer.current == null) return;
    clear();
    setHoldingNumber(null);
    if (Date.now() - started.current < HOLD_MS) setHint(true);
  }

  if (!simulated && !emergencyCallTarget(number, false)) return <p className="max-w-48 text-xs font-semibold text-ink">The app could not load the emergency number. For an emergency, call your local emergency service directly.</p>;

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
      <button type="button" disabled={holding} aria-expanded={confirming} aria-controls={confirmationId}
        onClick={() => confirming ? closeConfirmation() : openConfirmation()}
        className="min-h-11 rounded-xl px-3 text-xs font-semibold text-ink underline underline-offset-2">
        Use confirmation instead of holding
      </button>
      {confirming && (
        <div id={confirmationId} role="group" aria-label="Confirm emergency call" className="w-full rounded-xl border border-[var(--border-faint)] bg-cream p-3 text-sm">
          <p className="font-semibold text-ink">{simulated ? "Simulate opening the dialler?" : `Open the device dialler for ${number}?`}</p>
          <p className="mt-1 text-xs text-ink-500">{simulated ? "No real call will be placed." : "The device handles the call. The app does not confirm emergency response."}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={closeConfirmation} className="min-h-11 rounded-xl border border-[var(--border-faint)] px-3 text-xs font-bold text-ink">Cancel</button>
            <button type="button" onClick={confirmCall} className="ride-hold min-h-11 rounded-xl px-3 text-xs font-bold text-white">{simulated ? "Simulate call" : "Open dialler"}</button>
          </div>
        </div>
      )}
      <span id={hintId} role="status" className={`text-[11px] font-semibold ${hint || completed || simulated ? "text-[rgb(var(--ride-red))]" : "sr-only"}`}>
        {completed ? "Simulated emergency call complete. No call was placed." : simulated ? (holding ? "Keep holding to simulate" : "Practice only. Hold to simulate; no call will be placed.") : hint ? "Press and hold to call" : holding ? "Keep holding to call" : `Press and hold for about a second to call ${number}`}
      </span>
    </div>
  );
}
