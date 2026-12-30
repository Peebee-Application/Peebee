"use client";

import { ArrowRight, Store } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PushLink } from "./motion";
import "../../app/buy-redesign.css";
import { TYPE_CHAR_MS, TYPE_START_MS, typedLength } from "../../lib/buy-redesign";
export { typedLength };

export type BuyHeroSlide = {
  id: string;
  image: string | null;
  eyebrow: string;
  title: string;
  price?: number | null;
  compareAt?: number | null;
  href: string;
};

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";
function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia(REDUCE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
function readReducedMotion() { return window.matchMedia(REDUCE_QUERY).matches; }

export const BUY_HERO_CYCLE_MS = 5600;

/** How many characters of the title are typed at `elapsed` ms into a slide. */

/** Hero carousel: backgrounds cross-fade with blur (no slide), the title types itself, Shop now slides up. */
export function BuyHero({ slides, ariaLabel = "Featured from nearby shops" }: { slides: BuyHeroSlide[]; ariaLabel?: string }) {
  const [st, setSt] = useState({ index: 0, elapsed: 0 });
  const reduce = useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
  const count = slides.length;
  const { index, elapsed } = st;
  const setIndex = (i: number) => setSt({ index: i, elapsed: 0 });

  useEffect(() => {
    if (count === 0) return;
    const started = performance.now();
    const id = window.setInterval(() => {
      const t = performance.now() - started;
      if (t >= BUY_HERO_CYCLE_MS && count > 1 && !document.hidden) {
        setSt((cur) => ({ index: (cur.index + 1) % count, elapsed: 0 }));
        return;
      }
      setSt((cur) => ({ ...cur, elapsed: t }));
    }, reduce ? 500 : 40);
    return () => window.clearInterval(id);
  }, [index, count, reduce]);

  if (count === 0) return null;
  const slide = slides[Math.min(index, count - 1)]!;
  const typed = reduce ? slide.title.length : typedLength(slide.title, elapsed);
  const doneAt = TYPE_START_MS + slide.title.length * TYPE_CHAR_MS;
  const typing = !reduce && typed < slide.title.length;
  const shopUp = reduce || elapsed > doneAt + 150;
  const priceIn = reduce || elapsed > doneAt;

  return (
    <section className="buyx-hero" aria-roledescription="carousel" aria-label={ariaLabel}>
      {slides.map((s, i) => (
        <div key={s.id} className={`buyx-hero__bg${i === index ? " is-on" : ""}`} style={s.image ? { backgroundImage: `url("${s.image}")` } : undefined} aria-hidden />
      ))}
      <div className="buyx-hero__shade" aria-hidden />
      <div className="buyx-hero__copy" aria-live="off">
        <span className="buyx-hero__eb"><Store size={14} strokeWidth={2.4} aria-hidden /><span>{slide.eyebrow}</span></span>
        <p className="buyx-hero__tt">
          <span className="sr-only">{slide.title}</span>
          <span aria-hidden>{slide.title.slice(0, typed)}{(typing || elapsed < TYPE_START_MS) && !reduce && <i className="buyx-hero__caret" />}</span>
        </p>
        {slide.price != null && slide.price > 0 && (
          <p className="buyx-hero__pr" style={{ opacity: priceIn ? 1 : 0, transition: "opacity 350ms ease-out" }}>
            UGX<b>{Math.round(slide.price).toLocaleString("en-UG")}</b>
            {slide.compareAt != null && slide.compareAt > slide.price && <s>{Math.round(slide.compareAt).toLocaleString("en-UG")}</s>}
          </p>
        )}
        <PushLink href={slide.href} className={`buyx-hero__shop${shopUp ? " is-up" : ""}`} tabIndex={shopUp ? 0 : -1}>
          Shop now<ArrowRight size={18} strokeWidth={2.6} aria-hidden />
        </PushLink>
      </div>
      {count > 1 && (
        <div className="buyx-hero__dots" role="tablist" aria-label="Slides">
          {slides.map((s, i) => (
            <button key={s.id} type="button" role="tab" aria-selected={i === index} aria-current={i === index} aria-label={`Show ${s.title}`} onClick={() => setIndex(i)} />
          ))}
        </div>
      )}
    </section>
  );
}
