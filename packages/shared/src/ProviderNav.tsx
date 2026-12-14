"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/**
 * The gold section of the Provider bottom navigation, shared by the hub and every zone.
 *
 * It mirrors the customer app's menu: a horizontally scrolling track of icon + label items beside the black anchor
 * button (apps/customer/components/BottomNav.tsx). On top of that:
 * - only four items show at once; when there are more, the fourth is cut off at the right edge as a hint to swipe;
 * - the item you are on (or just tapped) moves to the first slot next to the anchor and the others shift along, so
 *   items that were off-screen rotate into view as you move around.
 */
export type GoldItem = { href: string; label: string; icon: import("lucide-react").LucideIcon; active: boolean };

/** How many items the track shows when it has more than that: three whole ones and most of the fourth. */
const PEEK_VISIBLE = 3.6;
const SLOTS = 4;

/** Items with the most recently selected one first. The rest keep their order, shifted along. */
export function useSelectedFirst<T extends { href: string; active: boolean }>(items: T[]): T[] {
  const [order, setOrder] = useState<string[]>([]);
  const [seen, setSeen] = useState<string | null>(null);
  const active = items.find(item => item.active)?.href ?? null;
  // Adjusting state while rendering (instead of in an effect) so the new order paints in the same frame.
  if (active !== seen) {
    setSeen(active);
    if (active) setOrder(previous => [active, ...previous.filter(href => href !== active)]);
  }
  const rank = (href: string) => { const at = order.indexOf(href); return at === -1 ? order.length : at; };
  return [...items].sort((a, b) => rank(a.href) - rank(b.href));
}

type TrackProps<T extends GoldItem> = {
  items: T[];
  label: string;
  /** Renders one item's link or button. `content` is the icon and label to put inside. */
  renderItem: (item: T, className: string, content: ReactNode) => ReactNode;
};

export function GoldTrack<T extends GoldItem>({ items, label, renderItem }: TrackProps<T>) {
  const ordered = useSelectedFirst(items);
  const list = useRef<HTMLUListElement>(null);
  const first = ordered[0]?.href;
  // Bring the first slot back into view after the order changes, the way the customer menu aligns its selection.
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollTo({ left: 0, behavior: reduced ? "instant" : "smooth" });
  }, [first]);
  const count = Math.max(1, ordered.length);
  const style = { "--nav-count": count, "--nav-visible": count > SLOTS ? PEEK_VISIBLE : count } as CSSProperties;
  return <div className="customer-nav-menu-track customer-nav-swap" style={style}>
    <ul ref={list} className="customer-nav-items customer-nav-items--rotating" aria-label={label}>
      {ordered.map(item => {
        const Icon = item.icon;
        const content = <><Icon strokeWidth={item.active ? 2.4 : 1.8} aria-hidden /><span>{item.label}</span></>;
        return <li key={item.href}>{renderItem(item, `customer-nav-item ${item.active ? "is-active" : ""}`, content)}</li>;
      })}
    </ul>
  </div>;
}
