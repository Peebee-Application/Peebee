"use client";

import { Baby, BookOpen, Dumbbell, Hammer, Pill, Shirt, ShoppingBasket, Smartphone, Sofa, Sparkles, Tag, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { SnapDots, useSnapTrack } from "../buy/motion";
import "../../app/shopping-collection.css";
import "../../app/buy-redesign.css";
import { FEATURED_VISIBLE_SLOTS, featuredScrollStart } from "../../lib/buy-redesign";

export type FeaturedTab<T> = { id: string; label: string; items: T[] };

const TAB_ICONS: Array<[RegExp, LucideIcon]> = [
  [/fashion|cloth|wear|boutique/i, Shirt],
  [/tech|phone|electronic|gadget|audio/i, Smartphone],
  [/beauty|skin|cosmetic/i, Sparkles],
  [/home|living|furniture|kitchen/i, Sofa],
  [/kid|baby|toy/i, Baby],
  [/sport|fitness/i, Dumbbell],
  [/book|stationery/i, BookOpen],
  [/grocer|food|fresh/i, ShoppingBasket],
  [/hardware|tool|build/i, Hammer],
  [/pharma|health/i, Pill],
];
export function featuredTabIcon(label: string): LucideIcon {
  return TAB_ICONS.find(([re]) => re.test(label))?.[1] ?? Tag;
}

/** Slots visible in the tab column. More tabs than this turn the column into a vertical snap scroller. */
export { FEATURED_VISIBLE_SLOTS, featuredScrollStart };

/**
 * Where a tapped tab should scroll so it lands in one of the two clear middle slots (2 or 3).
 * Returns the index of the first visible tab.
 */

/** Path for the panel: flat left edge, rounded right corners and a shallow page-colour notch with concave curves. */
export function featuredPanelPath(w: number, h: number, notchX: number, top: number, bottom: number, corner = 32, curve = 16): string {
  const R = Math.min(corner, h / 4);
  const yt = Math.max(R + curve, top);
  const yb = Math.min(h - R - curve, bottom);
  return `M0,0 L${w - R},0 Q${w},0 ${w},${R} L${w},${yt - curve} C${w},${yt} ${notchX},${yt} ${notchX},${yt + curve} L${notchX},${yb - curve} C${notchX},${yb} ${w},${yb} ${w},${yb + curve} L${w},${h - R} Q${w},${h} ${w - R},${h} L0,${h} Z`;
}

export function FeaturedTabsPanel<T>({
  tabs, itemKey, renderItem, initialTab,
}: {
  tabs: FeaturedTab<T>[];
  itemKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  initialTab?: string;
}) {
  const titleId = useId();
  const shown = tabs.filter((t) => t.items.length > 0);
  const [activeId, setActiveId] = useState(initialTab && shown.some((t) => t.id === initialTab) ? initialTab : shown[0]?.id ?? "");
  const active = shown.find((t) => t.id === activeId) ?? shown[0];
  const items = (active?.items ?? []).slice(0, 6);
  const panelRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const colRef = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const { index, moving, go } = useSnapTrack(track, items.length);
  const many = shown.length > FEATURED_VISIBLE_SLOTS;
  const [first, setFirst] = useState(0);

  // Size the tab column and clip the panel around it.
  const layout = useCallback(() => {
    const panel = panelRef.current, col = tabsRef.current;
    if (!panel || !col) return;
    const w = panel.clientWidth, h = panel.clientHeight;
    if (!w || !h) return;
    const D = 84, T = 58, B = 58;
    col.style.top = `${panel.offsetTop + T}px`;
    col.style.height = `${Math.max(160, h - T - B)}px`;
    col.style.left = `${panel.offsetLeft + w - D / 2}px`;
    col.style.width = `${D}px`;
    const pr = panel.getBoundingClientRect();
    const buttons = [...col.querySelectorAll<HTMLElement>("[role='tab']")];
    let labelLeft = Infinity;
    for (const b of buttons) {
      const label = b.querySelector("b");
      if (label) labelLeft = Math.min(labelLeft, label.getBoundingClientRect().left);
    }
    const notchX = Number.isFinite(labelLeft) ? Math.min(w - 20, labelLeft - pr.left - 12) : w - 32;
    const cr = col.getBoundingClientRect();
    const top = many ? cr.top - pr.top - 4 : (buttons[0]?.getBoundingClientRect().top ?? cr.top) - pr.top - 12;
    const lastB = buttons[Math.min(buttons.length, FEATURED_VISIBLE_SLOTS) - 1];
    const bottom = many ? cr.bottom - pr.top + 4 : (lastB?.getBoundingClientRect().bottom ?? cr.bottom) - pr.top + 12;
    const d = featuredPanelPath(w, h, notchX, top, bottom);
    panel.style.clipPath = `path('${d}')`;
    panel.dataset.notch = String(Math.round(w - notchX));
  }, [many]);

  useLayoutEffect(() => {
    layout();
    const panel = panelRef.current;
    if (!panel || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => layout());
    ro.observe(panel);
    return () => ro.disconnect();
  }, [layout, shown.length]);

  // Fade the outer two slots across their whole height while scrolling.
  const paintSlots = useCallback(() => {
    const col = colRef.current;
    if (!col || !many) return;
    const P = col.clientHeight / FEATURED_VISIBLE_SLOTS;
    const buttons = [...col.querySelectorAll<HTMLElement>("[role='tab']")];
    buttons.forEach((b, i) => {
      const slot = Math.round((i * P - col.scrollTop) / P);
      b.dataset.slot = String(slot);
    });
    setFirst(Math.round(col.scrollTop / P));
  }, [many]);

  useEffect(() => {
    const col = colRef.current;
    if (!col || !many) return;
    let raf = 0;
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paintSlots); };
    paintSlots();
    col.addEventListener("scroll", onScroll, { passive: true });
    return () => { cancelAnimationFrame(raf); col.removeEventListener("scroll", onScroll); };
  }, [many, paintSlots]);

  function pick(i: number) {
    const tab = shown[i];
    if (!tab) return;
    setActiveId(tab.id);
    go(0);
    const col = colRef.current;
    if (col && many) {
      const P = col.clientHeight / FEATURED_VISIBLE_SLOTS;
      const start = featuredScrollStart(i, first, shown.length);
      col.scrollTo({ top: start * P, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  }

  if (!active || items.length === 0) return null;
  const activeIndex = Math.min(index, items.length - 1);

  return (
    <section className="buyx-feat" aria-labelledby={titleId}>
      <div ref={panelRef} className="buyx-feat__panel market-product-featured">
        <h3 id={titleId} className="market-product-featured__title">featured</h3>
        <div className="market-product-featured__window">
          <div ref={track} className="market-product-featured__track" role="list" tabIndex={0} aria-label={`Featured ${active.label}`}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              go(activeIndex + (event.key === "ArrowRight" ? 1 : -1));
            }}
          >
            {items.map((item) => (
              <div className="market-product-featured__item" key={`${active.id}:${itemKey(item)}`} role="listitem">{renderItem(item)}</div>
            ))}
          </div>
        </div>
        <SnapDots count={items.length} index={activeIndex} moving={moving} labels={items.map((_, i) => `Show featured product ${i + 1}`)} onPick={go} />
      </div>
      {shown.length > 1 && (
        <div ref={tabsRef} className={`buyx-feat__tabs${many ? " is-scroll" : ""}`}>
          <div ref={colRef} className="buyx-feat__col" role="tablist" aria-orientation="vertical" aria-label="Featured categories">
            {shown.map((tab, i) => {
              const Icon = featuredTabIcon(tab.label);
              const on = tab.id === active.id;
              return (
                <button key={tab.id} type="button" role="tab" aria-selected={on} data-slot={many ? String(i - first) : undefined} className={`buyx-feat__tab${on ? " is-on" : ""}`} onClick={() => pick(i)}>
                  <Icon size={23} strokeWidth={1.9} aria-hidden />
                  <b>{tab.label}</b>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
