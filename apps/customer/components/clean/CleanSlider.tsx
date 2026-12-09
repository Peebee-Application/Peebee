"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

const ADVANCE_MS = 6000;
const RESUME_MS = 3000;

const REDUCED = "(prefers-reduced-motion: reduce)";
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(REDUCED);
      mq.addEventListener("change", notify);
      return () => mq.removeEventListener("change", notify);
    },
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
}

/**
 * Native snapping carousel: equal-height slides, no neighbour peek, dots below.
 * Auto-advances every 6 s and loops. A touch (or focus inside) pauses it, and it resumes
 * 3 s after the finger lifts. Off entirely when the device asks for reduced motion.
 */
export function CleanSlider({
  slides,
  label,
  paused = false,
  onIndex,
}: {
  slides: { key: string; label: string; node: ReactNode; card?: boolean; expanded?: boolean }[];
  label: string;
  /** Held from outside, e.g. while a sheet is open. */
  paused?: boolean;
  onIndex?: (index: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [interacting, setInteracting] = useState(false);
  const [tick, setTick] = useState(0);
  const delay = useRef(ADVANCE_MS);
  const resumeTimer = useRef<number | null>(null);
  const reduced = usePrefersReducedMotion();
  const count = slides.length;

  const goTo = useCallback((i: number, smooth = true) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: i * track.clientWidth, behavior: smooth && !reduced ? "smooth" : "auto" });
  }, [reduced]);

  // Follow the snap position, however it moved: swipe, dot or auto-advance.
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const i = Math.max(0, Math.min(count - 1, Math.round(track.scrollLeft / Math.max(1, track.clientWidth))));
        setIndex(i);
      });
    };
    track.addEventListener("scroll", onScroll, { passive: true });
    return () => { cancelAnimationFrame(raf); track.removeEventListener("scroll", onScroll); };
  }, [count]);

  useEffect(() => { onIndex?.(index); }, [index, onIndex]);

  // Keep the current slide in place when the width changes (rotation, resize).
  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { track.scrollLeft = index * track.clientWidth; });
    ro.observe(track);
    return () => ro.disconnect();
  }, [index]);

  const hold = useCallback(() => {
    if (resumeTimer.current) window.clearTimeout(resumeTimer.current);
    resumeTimer.current = null;
    setInteracting(true);
  }, []);
  const release = useCallback(() => {
    if (resumeTimer.current) window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => {
      resumeTimer.current = null;
      delay.current = RESUME_MS; // pick up 3 s after the finger lifts
      setInteracting(false);
    }, 0);
  }, []);
  useEffect(() => () => { if (resumeTimer.current) window.clearTimeout(resumeTimer.current); }, []);

  useEffect(() => {
    if (reduced || paused || interacting || count < 2) return;
    const t = window.setTimeout(() => {
      delay.current = ADVANCE_MS;
      if (document.hidden) { setTick((t) => t + 1); return; }
      // Wrapping back to the first slide jumps (a smooth scroll would stop on every snap point on the way).
      goTo((index + 1) % count, index + 1 < count);
    }, delay.current);
    return () => window.clearTimeout(t);
  }, [index, tick, reduced, paused, interacting, count, goTo]);

  return (
    <section className="cl-slider" aria-roledescription="carousel" aria-label={label}>
      <div
        ref={trackRef}
        className="cl-track"
        onPointerDown={hold}
        onPointerUp={release}
        onPointerCancel={release}
        onTouchStart={hold}
        onTouchEnd={release}
        onTouchCancel={release}
        onFocus={hold}
        onBlur={release}
      >
        {slides.map((s, i) => (
          <article
            key={s.key}
            className={`cl-slide${s.card ? " cl-slide--card" : ""}${s.expanded ? " cl-slide--expanded" : ""}`}
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${count}: ${s.label}`}
            aria-hidden={i !== index}
            inert={i !== index}
          >
            {s.node}
          </article>
        ))}
      </div>
      <div className="cl-dots" role="group" aria-label="Choose slide">
        {slides.map((s, i) => (
          <button key={s.key} type="button" aria-label={`Show ${s.label}`} aria-current={i === index ? "true" : undefined} onClick={() => { hold(); goTo(i); release(); }}>
            <i />
          </button>
        ))}
      </div>
    </section>
  );
}
