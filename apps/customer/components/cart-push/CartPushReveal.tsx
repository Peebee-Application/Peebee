"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DishCartReveal, type DishRevealLine } from "../food/DishCartReveal";
import { CART_REVEAL_MS } from "../../lib/dish-cart-reveal";
import "./cart-push.css";

export type CartPushLine = DishRevealLine & { imageUrl?: string | null };

type Api = {
  /** Call right after an item went into the cart: lifts the page and uncovers the cart panel. */
  reveal: (addedKey: string | null) => void;
  close: () => void;
  open: boolean;
};

const Ctx = createContext<Api | null>(null);
const DepthCtx = createContext(0);

/* Pages that own their add flow (the Eat venue menu) mount a provider around their own tree, but the add
   handlers can sit above it; a tiny module registry lets them trigger the reveal. The deepest provider wins. */
const registry = new Map<symbol, { depth: number; reveal: (key: string | null) => void }>();
export function triggerCartPushReveal(addedKey: string | null) {
  let best: { depth: number; reveal: (key: string | null) => void } | null = null;
  for (const entry of registry.values()) if (!best || entry.depth >= best.depth) best = entry;
  best?.reveal(addedKey);
}

/** Safe everywhere: outside a provider it does nothing, so shared cards can call it. */
export function useCartPushReveal(): Api {
  return useContext(Ctx) ?? { reveal: () => {}, close: () => {}, open: false };
}

/** The element that lifts: a page that marks its own root (the product page), else the app chrome surface, else <main>. */
function liftTarget(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-cart-push-lift]")
    ?? document.querySelector<HTMLElement>(".customer-chrome-surface")
    ?? document.querySelector<HTMLElement>(".app-stage__inner > main");
}

/**
 * One shared add-to-cart experience, the Eat dish screen's: the page lifts up and the cart panel
 * (DishCartReveal) rises in underneath it, both over --dish-push-ms (440ms); the panel's gold timer line
 * runs for CART_REVEAL_MS, then the page drops back.
 */
export function CartPushProvider({ lines, renderPhoto, children }: {
  lines: CartPushLine[];
  renderPhoto?: (line: CartPushLine) => ReactNode;
  children: ReactNode;
}) {
  const depth = useContext(DepthCtx) + 1;
  const [state, setState] = useState<{ open: boolean; addedKey: string | null; run: number }>({ open: false, addedKey: null, run: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lifted = useRef<HTMLElement | null>(null);
  const close = useCallback(() => setState((s) => ({ ...s, open: false })), []);
  const reveal = useCallback((addedKey: string | null) => {
    // Arm the transition first: the shell class has to be on (and styled) before the open attribute lands.
    const target = liftTarget();
    if (target) { target.classList.add("cart-push-shell"); void target.getBoundingClientRect(); lifted.current = target; }
    setState((s) => ({ open: true, addedKey, run: s.run + 1 }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState((s) => ({ ...s, open: false })), CART_REVEAL_MS);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    const id = Symbol("cart-push");
    registry.set(id, { depth, reveal });
    return () => { registry.delete(id); };
  }, [depth, reveal]);
  const api = useMemo(() => ({ reveal, close, open: state.open }), [reveal, close, state.open]);
  useEffect(() => {
    const target = lifted.current;
    if (!target) return;
    if (state.open) target.setAttribute("data-cart-push", "true"); else target.removeAttribute("data-cart-push");
  }, [state.open]);
  useEffect(() => () => { lifted.current?.removeAttribute("data-cart-push"); }, []);
  return (
    <DepthCtx.Provider value={depth}>
      <Ctx.Provider value={api}>
        {children}
        <DishCartReveal
          run={state.run}
          open={state.open}
          lines={lines}
          addedKey={state.addedKey}
          renderPhoto={(line) => renderPhoto ? renderPhoto(line as CartPushLine) : <CartPushPhoto src={(line as CartPushLine).imageUrl} />}
        />
        {state.open && <button type="button" className="cart-push-catch" aria-label="Back to shopping" onClick={close} />}
      </Ctx.Provider>
    </DepthCtx.Provider>
  );
}

function CartPushPhoto({ src }: { src?: string | null }) {
  // Product photos are plain URLs or blob URLs; next/image is not needed for a 64px thumbnail.
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <span className="cart-push-photo-empty" aria-hidden />;
}
