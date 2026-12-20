"use client";

import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { homeHeroImage, type HomeSuggestion } from "../../lib/personalized-home";
import "./home-deck.css";

// Match My Wallet's lift, tilt, tuck and settle. Only the tint layer
// changes opacity; the cards themselves are always solid.
const shuffle = { duration: 760, easing: "cubic-bezier(.4,0,.2,1)", fill: "both" as const };
const moduleLabels = { ride: "Ride", eat: "Eat", buy: "Buy", work: "Work", learn: "Learn" };
const settle = { duration: 320, easing: "cubic-bezier(.22,1,.36,1)" };
const wrap = (i: number, count: number) => (i + count) % count;
const tint = (depth: number) => ({
  backgroundColor: depth >= 2 ? "var(--ph-deck-gray-light)" : "var(--ph-deck-gray)",
  opacity: depth === 1 ? .5 : depth >= 2 ? .7 : 0,
});
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function pose(depth: number) {
  const layer = Math.min(depth, 2);
  // Preserve the existing 8px slices and 3.5% / 7% insets. The 3D
  // depth and tilt are applied in flight, not to the settled silhouette.
  return `translate3d(0px,${-8 * layer}px,0px) rotateX(0deg) rotateY(0deg) rotateZ(0deg) scale(${1 - layer * 0.07},1)`;
}
function dragPose(x: number) {
  return `translate3d(${x}px,${-Math.abs(x) * 0.12}px,${Math.abs(x) * 0.4}px) rotateX(${Math.abs(x) * 0.05}deg) rotateY(${x * 0.12}deg) rotateZ(${x * 0.035}deg) scale(1)`;
}
type Flight = { cards: HomeSuggestion[]; from: number; to: number; side: number; start: string };
type Drag = { id: number; x: number; y: number; dx: number; horizontal: boolean };

function HeroTitle({ title, titleKeyword }: Pick<HomeSuggestion, "title" | "titleKeyword">) {
  const start = titleKeyword ? title.indexOf(titleKeyword) : -1;
  if (start < 0) return <h2>{title}</h2>;
  const end = start + titleKeyword.length;
  return <h2>{title.slice(0, start)}<span className="ph-hero-keyword">{title.slice(start, end)}</span>{title.slice(end)}</h2>;
}

export function HomeSuggestionDeck({ suggestions, index, onSelect, onOptions }: {
  suggestions: HomeSuggestion[];
  index: number;
  onSelect: (id: string) => void;
  onOptions: () => void;
}) {
  const [flight, setFlight] = useState<Flight | null>(null);
  const cards = flight?.cards ?? suggestions;
  const frontIndex = flight?.from ?? index;
  const active = cards[frontIndex];
  const count = cards.length;
  const nodes = useRef(new Map<string, HTMLElement>());
  const busy = useRef(false);
  const drag = useRef<Drag | null>(null);
  const frame = useRef<number | null>(null);
  const settling = useRef<Animation | null>(null);
  const suppressClick = useRef(false);
  const select = useRef(onSelect);

  useLayoutEffect(() => { select.current = onSelect; }, [onSelect]);
  useLayoutEffect(() => {
    if (!flight) return;
    let alive = true;
    const animations: Animation[] = [];
    const { cards, from, to, side, start } = flight;
    const count = cards.length;
    for (let position = 0; position < count; position++) {
      const node = nodes.current.get(cards[position]!.id);
      if (!node) continue;
      const before = wrap(position - from, count);
      const after = wrap(position - to, count);
      const end = { transform: pose(after), zIndex: count - after, offset: 1 };
      const shuffleFrames: Keyframe[] = before === 0 ? [
        { transform: start, zIndex: count + 1, offset: 0 },
        { transform: `translate3d(${side * 22}px,-48px,90px) rotateX(22deg) rotateY(${side * -12}deg) rotateZ(${side * 3}deg) scale(.98)`, zIndex: count + 1, offset: .34 },
        { transform: `translate3d(${side * 26}px,-58px,70px) rotateX(24deg) rotateY(${side * -10}deg) rotateZ(${side * 2}deg) scale(.96)`, zIndex: count + 1, offset: .48 },
        { zIndex: count + 1, offset: .499 },
        { zIndex: count - after, offset: .5 },
        { transform: `translate3d(${side * 16}px,-48px,-70px) rotateX(18deg) rotateY(${side * -6}deg) scale(.94)`, zIndex: count - after, offset: .64 },
        end,
      ] : [
        { transform: pose(before), zIndex: count - before, offset: 0 },
        { transform: pose(before), zIndex: count - before, offset: .22 },
        { zIndex: count - before, offset: .499 },
        { zIndex: count - after, offset: .5 },
        end,
      ];
      animations.push(node.animate(shuffleFrames, shuffle));
      const overlay = node.querySelector(".ph-deck-tint");
      if (overlay) animations.push(overlay.animate([
        { ...tint(before), offset: 0 },
        { ...tint(before), offset: before === 0 ? .48 : .22 },
        { ...tint(after), offset: 1 },
      ], shuffle));
    }
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      if (!alive) return;
      const outgoing = nodes.current.get(cards[from]!.id);
      if (outgoing) outgoing.style.transform = pose(wrap(from - to, count));
      select.current(cards[to]!.id);
      setFlight(null);
      busy.current = false;
    });
    return () => {
      alive = false;
      animations.forEach(animation => animation.cancel());
    };
  }, [flight]);

  useLayoutEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    settling.current?.cancel();
  }, []);

  function switchCard(direction: 1 | -1, advance: 1 | -1 = 1) {
    if (!active || count < 2 || busy.current) return;
    const target = wrap(frontIndex + advance, count);
    const node = nodes.current.get(active.id);
    const start = node ? getComputedStyle(node).transform : pose(0);
    settling.current?.cancel();
    if (reducedMotion() || !node?.animate) {
      if (node) node.style.transform = pose(0);
      select.current(cards[target]!.id);
      return;
    }
    busy.current = true;
    setFlight({ cards, from: frontIndex, to: target, side: direction === 1 ? -1 : 1, start });
  }

  function movePointer(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId || busy.current || !active) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.horizontal) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; }
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
      start.horizontal = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    start.dx = dx;
    suppressClick.current = true;
    if (reducedMotion() || frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const node = nodes.current.get(active.id);
      if (node && drag.current?.horizontal) {
        node.style.transform = dragPose(Math.max(-64, Math.min(64, drag.current.dx * .4)));
      }
    });
  }

  function endPointer(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    drag.current = null;
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
    if (!start.horizontal || !active) return;
    if (!cancelled && Math.abs(start.dx) >= 40) {
      const direction = start.dx < 0 ? 1 : -1;
      switchCard(direction, direction);
      return;
    }
    const node = nodes.current.get(active.id);
    if (!node) return;
    const from = getComputedStyle(node).transform;
    node.style.transform = pose(0);
    settling.current?.cancel();
    if (!reducedMotion() && node.animate) settling.current = node.animate([{ transform: from }, { transform: pose(0) }], settle);
  }

  if (!active) return null;
  return (
    <section className="ph-deck-wrap" aria-label="Suggested next move">
      <div className="ph-deck" data-count={Math.min(count, 3)} role="group" aria-label="Home suggestions" aria-roledescription="carousel"
        tabIndex={count > 1 ? 0 : undefined}
        onKeyDown={event => {
          suppressClick.current = false;
          if (event.target !== event.currentTarget || count < 2 || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
          event.preventDefault();
          const direction = event.key === "ArrowRight" ? 1 : -1;
          switchCard(direction, direction);
        }}
        onPointerDown={event => {
          suppressClick.current = false;
          if (!event.isPrimary || event.button !== 0 || count < 2 || busy.current || (event.target as Element).closest("button")) return;
          settling.current?.cancel();
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, horizontal: false };
        }}
        onPointerMove={movePointer}
        onPointerUp={event => endPointer(event, false)}
        onPointerCancel={event => endPointer(event, true)}
        onLostPointerCapture={event => endPointer(event, true)}
        onClickCapture={event => {
          if (!suppressClick.current && !busy.current) return;
          event.preventDefault();
          event.stopPropagation();
          suppressClick.current = false;
        }}>
        {cards.map((card, position) => {
          const depth = wrap(position - frontIndex, count);
          const after = flight ? wrap(position - flight.to, count) : depth;
          if (depth > 2 && after > 2) return null;
          const image = homeHeroImage(card.image);
          const front = depth === 0;
          return (
            <article key={card.id} ref={node => { if (node) nodes.current.set(card.id, node); else nodes.current.delete(card.id); }}
              className={`ph-hero ph-deck-layer${image.startsWith("/home-hero/") ? " ph-hero--photographic" : ""}`}
              data-depth={depth} data-module={card.interest} aria-label={`${moduleLabels[card.interest]} suggestion, ${frontIndex + 1} of ${count}`} aria-hidden={!front} inert={!front || !!flight}
              style={{ transform: pose(depth), zIndex: count - depth }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image} alt="" draggable={false} decoding="async" fetchPriority={front ? "high" : "low"} />
              <div className="ph-hero-shade" />
              <span className="ph-deck-tint" aria-hidden="true" style={tint(depth)} />
              <button type="button" aria-label="Suggestion preferences" className="ph-hero-options" onClick={onOptions}><MoreHorizontal size={26} aria-hidden /></button>
              <div className="ph-hero-copy"><HeroTitle title={card.title} titleKeyword={card.titleKeyword} /><p className="ph-hero-detail">{card.detail}</p><p className="ph-hero-reason">{card.reason}</p></div>
              <Link className="ph-primary" href={card.href} draggable={false}>{card.action}</Link>
            </article>
          );
        })}
      </div>
      <span className="sr-only" aria-live="polite" aria-atomic="true">{moduleLabels[active.interest]}: {active.title}, {frontIndex + 1} / {count}</span>
      {count > 1 && <button type="button" className="ph-deck-switch" aria-label="Swipe to switch or tap for the next suggestion" aria-disabled={!!flight} onClick={() => switchCard(1)}>Swipe to switch</button>}
    </section>
  );
}
