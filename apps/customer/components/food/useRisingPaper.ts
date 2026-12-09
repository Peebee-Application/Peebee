"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PAPER_HEADER_GAP, pullUpRange, splitPull, followPull, springSettled, springStep } from "../../lib/dish-paper";

/** True when the person asked their device for less motion. */
export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

/**
 * The dish "receipt paper". A vertical drag or wheel lifts the whole paper up over the photo
 * (with rubber-band resistance); letting go springs it gently back to its resting place.
 * The paper's own content never scrolls. Motion is written straight to the DOM, not React state.
 */
export function useRisingPaper({ enabled }: { enabled: boolean }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<HTMLElement | null>(null);
  const raw = useRef(0);
  const lift = useRef(0);
  const velocity = useRef(0);
  const frame = useRef(0);
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gesture = useRef<{ id: number; x: number; y: number; raw0: number; claimed: boolean; lastY: number; lastT: number; v: number } | null>(null);
  const suppressClick = useRef(false);
  const held = useRef(false);
  const maxLift = useRef(280);
  const innerMax = useRef(0);
  const inner = useRef(0);

  const apply = useCallback((value: number) => {
    lift.current = value;
    const paper = paperRef.current;
    const root = rootRef.current;
    const total = maxLift.current + innerMax.current;
    const split = splitPull(value, maxLift.current);
    inner.current = split.inner;
    if (paper) paper.style.transform = split.paper === 0 ? "" : `translate3d(0, ${-split.paper}px, 0)`;
    const scroller = paper?.querySelector<HTMLElement>(".menu-item-detail-card__scroll");
    if (scroller) scroller.style.transform = split.inner === 0 ? "" : `translate3d(0, ${-split.inner}px, 0)`;
    if (root) root.style.setProperty("--dish-lift", String(Math.max(0, Math.min(1, value / Math.max(1, total)))));
  }, []);

  const stopSpring = useCallback(() => { cancelAnimationFrame(frame.current); frame.current = 0; }, []);

  const measure = useCallback(() => {
    const paper = paperRef.current;
    const content = paper?.querySelector<HTMLElement>(".menu-item-detail-card__content");
    const root = rootRef.current;
    const nav = root?.querySelector<HTMLElement>(".menu-item-deck__footer .customer-nav-shell");
    if (paper && content && nav) {
      const paperRect = paper.getBoundingClientRect();
      const stageTop = Number.parseFloat(getComputedStyle(root ?? document.documentElement).paddingTop) || 0;
      const range = pullUpRange({
        // The content sits inside the inner-scroll wrapper, so its rect already includes the inner offset.
        contentBottom: content.getBoundingClientRect().bottom,
        lift: lift.current,
        navTop: nav.getBoundingClientRect().top,
        // The paper's layout top (its zigzag) with the current lift added back.
        paperRestTop: paperRect.top + (lift.current - inner.current),
        topLimit: Math.max(PAPER_HEADER_GAP, stageTop - 2),
      });
      maxLift.current = range.paperMax;
      innerMax.current = range.innerMax;
      return;
    }
    maxLift.current = Math.max(120, (paper?.offsetTop ?? 360) - PAPER_HEADER_GAP);
    innerMax.current = 0;
  }, []);

  const release = useCallback(() => {
    if (held.current) return;
    stopSpring();
    raw.current = 0;
    let state = { lift: lift.current, velocity: velocity.current };
    let last = performance.now();
    const tick = (now: number) => {
      state = springStep(state, (now - last) / 1000);
      last = now;
      if (springSettled(state)) { apply(0); velocity.current = 0; frame.current = 0; return; }
      // A little bounce is fine, but never below rest: the paper's bottom must stay behind the nav bar.
      apply(Math.max(0, state.lift));
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }, [apply, stopSpring]);

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    if (releaseTimer.current) clearTimeout(releaseTimer.current);
  }, []);

  // Reduced motion (or leaving the screen) always returns the paper to rest without animating.
  useEffect(() => { if (!enabled) { stopSpring(); raw.current = 0; velocity.current = 0; apply(0); } }, [enabled, apply, stopSpring]);

  const setRaw = useCallback((next: number) => {
    const total = maxLift.current + innerMax.current;
    raw.current = Math.max(-200, Math.min(next, total * 8));
    const value = followPull(raw.current, total);
    velocity.current = 0;
    apply(value);
  }, [apply]);

  const onPointerDown = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (!enabled || (event.pointerType === "mouse" && event.button !== 0)) return;
    // Taps on the choices (chips, size switch, stepper, links) never start a paper drag.
    if ((event.target as HTMLElement).closest("button, a, input, textarea, select, [role='radio']")) { gesture.current = null; return; }
    stopSpring();
    measure();
    // Catching the paper mid-spring keeps its place: the drag resumes from where it is.
    const current = lift.current;
    raw.current = current;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, raw0: current, claimed: false, lastY: event.clientY, lastT: performance.now(), v: 0 };
  }, [enabled, measure, stopSpring]);

  const onPointerMove = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    const dx = event.clientX - g.x;
    const dy = event.clientY - g.y;
    if (!g.claimed) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        g.claimed = true;
        suppressClick.current = true;
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
      } else return;
    }
    const now = performance.now();
    const before = lift.current;
    setRaw(g.raw0 - dy);
    const dt = Math.max(1, now - g.lastT) / 1000;
    g.v = 0.6 * g.v + 0.4 * ((lift.current - before) / dt);
    g.lastT = now;
    g.lastY = event.clientY;
  }, [setRaw]);

  const endGesture = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    gesture.current = null;
    if (g.claimed) {
      try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* already released */ }
      velocity.current = Math.max(-900, Math.min(900, performance.now() - g.lastT < 90 ? g.v * 0.5 : 0));
      setTimeout(() => { suppressClick.current = false; }, 0);
      release();
    }
  }, [release]);

  const onWheel = useCallback((event: React.WheelEvent<HTMLElement>) => {
    if (!enabled || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
    if ((event.target as HTMLElement).closest("textarea, [data-paper-scroll]")) return;
    if (!frame.current && !releaseTimer.current) measure();
    stopSpring();
    if (releaseTimer.current) clearTimeout(releaseTimer.current);
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
    // Wheel travel is gentler than a finger: the paper follows at 70% so a flick doesn't fly.
    setRaw((lift.current >= 0 && raw.current < lift.current ? lift.current : raw.current) + event.deltaY * unit * 0.7);
    releaseTimer.current = setTimeout(() => { releaseTimer.current = null; release(); }, 170);
  }, [enabled, measure, release, setRaw, stopSpring]);

  const onClickCapture = useCallback((event: React.MouseEvent<HTMLElement>) => {
    if (suppressClick.current) { event.stopPropagation(); event.preventDefault(); }
  }, []);

  // Keyboard: focusing something hidden below the fold lifts the paper to show it and holds it there.
  const onFocusCapture = useCallback((event: React.FocusEvent<HTMLElement>) => {
    const paper = paperRef.current;
    const target = event.target as HTMLElement;
    if (!enabled || !paper || !paper.contains(target)) return;
    measure();
    const root = rootRef.current;
    const bottomLimit = (root?.getBoundingClientRect().bottom ?? window.innerHeight) - 120;
    const overflow = target.getBoundingClientRect().bottom - bottomLimit;
    if (overflow > 0) {
      held.current = true;
      stopSpring();
      raw.current = Math.min(maxLift.current, lift.current + overflow);
      velocity.current = 0;
      apply(raw.current);
    }
  }, [apply, enabled, measure, stopSpring]);

  const onBlurCapture = useCallback((event: React.FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && paperRef.current?.contains(next)) return;
    if (held.current) { held.current = false; release(); }
  }, [release]);

  return {
    rootRef,
    paperRef,
    rootHandlers: { onPointerDown, onPointerMove, onPointerUp: endGesture, onPointerCancel: endGesture, onWheel, onClickCapture, onFocusCapture, onBlurCapture },
  };
}
