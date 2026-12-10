"use client";

import { ShoppingCart } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CART_REVEAL_MS, revealOrder } from "../../lib/dish-cart-reveal";
import "./dish-cart-reviews.css";

export type DishRevealLine = { key: string; name: string; unitPrice: number; quantity: number; choiceNames?: string[] };

function Price({ value }: { value: number }) {
  return <span className="dish-reveal-price"><sup>UGX</sup>{value.toLocaleString("en-UG")}</span>;
}

/**
 * Uncovered when the dish page lifts after Add to cart: the cart list with the dish just added sliding in
 * on a gold highlight, and a thin gold line that runs down until the page drops back (CART_REVEAL_MS).
 * The page owns the lift; this panel only sits underneath it.
 */
const subscribeNever = () => () => {};

export function DishCartReveal({ open, run = 0, lines, addedKey, renderPhoto }: {
  open: boolean;
  /** Counts adds; restarts the added row's slide-in and the gold timer line without remounting the panel. */
  run?: number;
  lines: DishRevealLine[];
  addedKey: string | null;
  renderPhoto: (line: DishRevealLine) => ReactNode;
}) {
  // Always mounted (parked below the screen while closed) so opening and closing are both CSS transitions
  // that start in the same frame as the page's lift or drop.
  // false on the server and during hydration (the portal target is document.body), true afterwards.
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  if (!mounted) return null;
  const ordered = revealOrder(lines, addedKey).slice(0, 3);
  const count = lines.reduce((n, line) => n + line.quantity, 0);
  const total = lines.reduce((n, line) => n + line.unitPrice * line.quantity, 0);
  return createPortal(
    <div className="dish-push-clip dish-push-clip--bottom">
    <section className="dish-reveal" data-open={open ? "true" : undefined} aria-live="polite" aria-label="Added to cart" style={{ ["--dish-reveal-ms" as string]: `${CART_REVEAL_MS}ms` }}>
      <span key={`timer-${run}`} className="dish-reveal__timer" aria-hidden />
      <header className="dish-reveal__head">
        <h2>Added to cart</h2>
        <span>{count} item{count === 1 ? "" : "s"}</span>
      </header>
      <ul className="dish-reveal__list">
        {ordered.map((line) => (
          <li key={line.key === addedKey ? `${line.key}-${run}` : line.key} className="dish-reveal__row" data-new={line.key === addedKey ? "true" : undefined}>
            <span className="dish-reveal__img">{renderPhoto(line)}</span>
            <span className="dish-reveal__text">
              <strong>{line.name}</strong>
              <small>{line.choiceNames?.length ? line.choiceNames.join(" · ") : `Quantity ${line.quantity}`}</small>
            </span>
            <span className="dish-reveal__amount">
              <Price value={line.unitPrice * line.quantity} />
              <small>× {line.quantity}</small>
            </span>
          </li>
        ))}
      </ul>
      <footer className="dish-reveal__total"><span>Items total</span><Price value={total} /></footer>
    </section>
    </div>,
    document.body,
  );
}

/** The bottom-bar cart button, right of the back chevron. Its count badge hangs over the top-right corner. */
export function DishNavCartButton({ count, onClick }: { count: number; onClick: () => void }) {
  const [pop, setPop] = useState(false);
  const last = useRef(count);
  useEffect(() => {
    if (count === last.current) return;
    const grew = count > last.current;
    last.current = count;
    if (!grew) return;
    setPop(true);
    const timeout = window.setTimeout(() => setPop(false), 520);
    return () => window.clearTimeout(timeout);
  }, [count]);
  return (
    <div className="customer-nav-anchor dish-nav-cart" data-pop={pop ? "true" : undefined}>
      <button type="button" className="customer-nav-anchor-button" aria-label={`Open cart, ${count} ${count === 1 ? "item" : "items"}`} aria-haspopup="dialog" onClick={onClick}>
        <i className="dish-nav-cart__icon"><ShoppingCart aria-hidden /><b className="dish-nav-cart__badge">{count > 99 ? "99+" : count}</b></i>
      </button>
    </div>
  );
}
