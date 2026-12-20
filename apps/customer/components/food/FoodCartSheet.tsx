"use client";

import { ChevronDown, ChevronLeft, ChefHat, Minus, Plus, Trash2, UtensilsCrossed } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { prefersReducedMotion, sheetShouldClose } from "../../lib/buy-motion";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { formatUgx } from "../../lib/order-display";
import { RollingCount, SwipeRow } from "../buy/motion";
import { NavAction } from "../NavAction";

export type FoodCartSheetLine = { key: string; name: string; unitPrice: number; quantity: number; choiceNames?: string[] };
export type FoodCartSheetGroup = {
  /** "here" for this venue's own cart, otherwise the combined venue's id. */
  id: string;
  name: string;
  /** Joined to this venue's delivery (one rider collects both). */
  combined?: boolean;
  lines: FoodCartSheetLine[];
};

/** Currency is secondary to the amount on the cart's dark surface. */
function SheetPrice({ value }: { value: number }) {
  return <span className="cart-reveal-price"><sup>UGX</sup>{" "}{value.toLocaleString("en-UG")}</span>;
}

const subscribeNothing = () => () => {};
const clientReady = () => true;
const serverNotReady = () => false;
// A dish page owns its own bottom bar inside main; only a nav outside main can serve the open cart.
const navIsPresent = () => [...document.querySelectorAll("nav.customer-nav")].some((nav) => !nav.closest("main"));
function subscribeNavPresence(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

/** "3 items from 2 places" / "2 items from Green Table". */
export function foodCartSummary(groups: FoodCartSheetGroup[]): string {
  const live = groups.filter((g) => g.lines.length > 0);
  const count = live.reduce((n, g) => n + g.lines.reduce((m, l) => m + l.quantity, 0), 0);
  if (count === 0) return "Your cart is empty";
  const items = `${count} item${count === 1 ? "" : "s"}`;
  return live.length > 1 ? `${items} from ${live.length} places` : `${items} from ${live[0].name}`;
}

/**
 * The food cart as Buy's pull-up cart: the page lifts away to uncover a dark sheet with each venue's dishes (grouped
 * when two venues share one delivery), a stepper per dish, remove, and the items total. While it's open the bottom nav
 * becomes Back + "Continue to delivery", which goes to the existing Delivery and payment step. Drag down or Back closes it.
 */
export function FoodCartSheet({ isOpen, groups, renderPhoto, onClose, onQuantity, onRemove, onContinue, continueDisabled = false, continueWith }: {
  isOpen: boolean;
  groups: FoodCartSheetGroup[];
  renderPhoto: (groupId: string, line: FoodCartSheetLine) => ReactNode;
  onClose: () => void;
  onQuantity: (groupId: string, key: string, delta: -1 | 1) => void;
  onRemove: (groupId: string, key: string) => void;
  onContinue: () => void;
  continueDisabled?: boolean;
  continueWith?: string;
}) {
  const portalReady = useSyncExternalStore(subscribeNothing, clientReady, serverNotReady);
  const navPresent = useSyncExternalStore(isOpen ? subscribeNavPresence : subscribeNothing, navIsPresent, serverNotReady);
  const drawerRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  const [dragY, setDragY] = useState(0);
  const [sheetH, setSheetH] = useState(640);
  const [dragPhase, setDragPhase] = useState<"idle" | "drag" | "settle">("idle");
  const drag = useRef({ y: 0, t: 0, vy: 0, origin: 0, active: false });

  const live = groups.filter((g) => g.lines.length > 0);
  const count = live.reduce((n, g) => n + g.lines.reduce((m, l) => m + l.quantity, 0), 0);
  const total = live.reduce((n, g) => n + g.lines.reduce((m, l) => m + l.unitPrice * l.quantity, 0), 0);
  const combined = live.length > 1;

  // The cart and the shared navigation own focus while the page is lifted away.
  useEffect(() => {
    if (!isOpen || !portalReady) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const background = [...document.querySelectorAll<HTMLElement>("main, .customer-header")].filter((el) => !el.closest(".food-cart-layer"));
    const previousInert = background.map((el) => el.inert);
    background.forEach((el) => { el.inert = true; });
    drawerRef.current?.querySelector<HTMLButtonElement>(".cart-reveal-close")?.focus({ preventScroll: true });
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); }
      if (event.key !== "Tab") return;
      const controls = [...document.querySelectorAll<HTMLElement>(".food-cart-layer.is-open button, .food-cart-layer.is-open a[href], .customer-nav button, .customer-nav a[href]")]
        .filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert]") && el.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement as HTMLElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement as HTMLElement))) { event.preventDefault(); first?.focus(); }
    }
    window.addEventListener("keydown", onKey);
    document.documentElement.classList.add("peebee-cart-drawer-open");
    return () => {
      document.documentElement.classList.remove("peebee-cart-drawer-open");
      document.body.style.overflow = previousOverflow;
      background.forEach((el, i) => { el.inert = previousInert[i]!; });
      window.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isOpen, portalReady]);

  const continueLabel = count > 0 ? (continueWith ? `Continue with ${continueWith}` : "Continue to delivery") : "Back to menu";
  const doContinue = () => { if (count > 0) onContinue(); else onClose(); };
  // While open, the shared bottom nav becomes Back + this cart's next step (above the venue's own Cart action).
  useRegisterNavBack(isOpen && navPresent, onClose, 2);
  useRegisterNavPrimaryAction(
    isOpen && navPresent ? { tone: "step", label: continueLabel, detail: count > 0 ? formatUgx(total) : undefined, disabled: count > 0 && continueDisabled, onClick: doContinue } : null,
    2,
  );

  if (!portalReady || typeof document === "undefined") return null;

  const dim = !isOpen || dragPhase === "idle" ? 1 : Math.max(0, 1 - dragY / Math.max(1, sheetH));
  function pointerDown(event: ReactPointerEvent, fromBody: boolean) {
    if ((event.target as HTMLElement).closest("button, a, input")) return;
    if (fromBody && (bodyRef.current?.scrollTop ?? 0) > 0) return;
    setSheetH(drawerRef.current?.offsetHeight || 640);
    drag.current = { y: event.clientY, t: performance.now(), vy: 0, origin: dragY, active: true };
    setDragPhase("drag");
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function pointerMove(event: ReactPointerEvent) {
    if (!drag.current.active) return;
    const now = performance.now();
    const step = event.clientY - drag.current.y;
    drag.current.vy = step / Math.max(1, now - drag.current.t);
    drag.current.t = now;
    drag.current.y = event.clientY;
    drag.current.origin = Math.max(0, drag.current.origin + step);
    setDragY(drag.current.origin);
  }
  function pointerUp() {
    if (!drag.current.active) return;
    drag.current.active = false;
    const close = sheetShouldClose(dragY, drag.current.vy);
    if (prefersReducedMotion()) { setDragY(0); setDragPhase("idle"); if (close) onClose(); return; }
    setDragPhase("settle");
    if (close) {
      setDragY(sheetH || 640);
      window.setTimeout(() => { setDragY(0); setDragPhase("idle"); onClose(); }, 300);
    } else {
      setDragY(0);
      window.setTimeout(() => setDragPhase("idle"), 260);
    }
  }
  const dragStyle = dragPhase === "idle" ? undefined : {
    transform: `translateY(${dragY}px)`,
    transition: dragPhase === "drag" ? "none" : dragY === 0 ? "transform 250ms cubic-bezier(.34,1.3,.64,1)" : "transform 300ms ease-out",
  };
  return createPortal(
    <div
      className={`menu-item-cart-layer marketplace-cart-layer food-cart-layer${isOpen ? " is-open" : ""}`}
      aria-hidden={!isOpen}
      inert={!isOpen}
      style={{ ["--cart-dim" as string]: String(isOpen ? dim : 0) }}
    >
      <button type="button" className="menu-item-cart-layer__backdrop" aria-label="Back to menu" tabIndex={-1} onClick={onClose} />
      <aside ref={drawerRef} className="menu-item-cart-drawer cart-reveal" role="dialog" aria-modal="true" aria-labelledby="food-cart-title" style={dragStyle}>
        <span className="food-cart-grab" aria-hidden="true" />
        <header className="cart-reveal-heading" onPointerDown={(e) => pointerDown(e, false)} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}>
          <div>
            <h2 id="food-cart-title">Your cart</h2>
            <p aria-live="polite">{foodCartSummary(groups)}</p>
          </div>
          <button type="button" className="cart-reveal-close" aria-label="Close cart" onClick={onClose}><ChevronDown size={26} aria-hidden /></button>
        </header>

        <div ref={bodyRef} className="cart-reveal-body" onPointerDown={(e) => pointerDown(e, true)} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}>
          {count === 0 ? (
            <div className="cart-reveal-empty">
              <UtensilsCrossed size={44} aria-hidden />
              <h3>Your cart is empty</h3>
              <p>Add dishes from the menu and they’ll appear here.</p>
              <button type="button" onClick={onClose}>Back to menu</button>
            </div>
          ) : (
            live.map((group, gi) => (
              <section key={group.id} className="food-cart-group" aria-label={group.name}>
                <p className="food-cart-group__name">
                  {gi === 0 ? <UtensilsCrossed size={16} aria-hidden /> : <ChefHat size={16} aria-hidden />}
                  <span>{group.name}{combined && gi > 0 ? " · combined delivery" : ""}</span>
                </p>
                <ul className="cart-reveal-items">
                  {group.lines.map((line) => {
                    const detail = [line.choiceNames?.length ? line.choiceNames.join(", ") : null, `${formatUgx(line.unitPrice)} each`].filter(Boolean).join(" · ");
                    return (
                      <SwipeRow key={line.key} id={`${group.id}:${line.key}`} label={line.name} onRemove={() => onRemove(group.id, line.key)}>
                        <div className="cart-reveal-row">
                          <div className="cart-reveal-image">{renderPhoto(group.id, line)}</div>
                          <div className="cart-reveal-product"><h3>{line.name}</h3><p>{detail}</p></div>
                          <div className="cart-reveal-line-price"><SheetPrice value={line.unitPrice * line.quantity} /></div>
                          <div className="field-box cart-reveal-quantity" role="group" aria-label={`Quantity of ${line.name}`}>
                            <button type="button" onClick={() => onQuantity(group.id, line.key, -1)} disabled={line.quantity <= 1} aria-label={`Decrease quantity of ${line.name}`}><Minus size={18} aria-hidden /></button>
                            <span aria-live="polite"><RollingCount value={line.quantity} /></span>
                            <button type="button" onClick={() => onQuantity(group.id, line.key, 1)} disabled={line.quantity >= 50} aria-label={`Increase quantity of ${line.name}`}><Plus size={18} aria-hidden /></button>
                          </div>
                          <button type="button" className="cart-reveal-remove" onClick={() => onRemove(group.id, line.key)} aria-label={`Remove ${line.name}`} title="Remove dish"><Trash2 size={20} aria-hidden /></button>
                        </div>
                      </SwipeRow>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>

        {count > 0 && (
          <footer className={`cart-reveal-footer${navPresent ? " has-shared-nav" : ""}`}>
            <div className="cart-reveal-subtotal">
              <span>Items total ({count} item{count === 1 ? "" : "s"})</span>
              <SheetPrice value={total} />
            </div>
            <p>{combined ? "One rider collects from both places. Delivery calculated at checkout." : "Delivery calculated at checkout."}</p>
            {!navPresent && (
              <div className="customer-nav-shell cart-reveal-nav">
                <div className="customer-nav-anchor"><button type="button" className="customer-nav-anchor-button" aria-label="Back to menu" onClick={onClose}><ChevronLeft aria-hidden /></button></div>
                <NavAction action={{ label: continueLabel, detail: formatUgx(total), disabled: continueDisabled, onClick: onContinue }} />
              </div>
            )}
          </footer>
        )}
      </aside>
    </div>,
    document.body,
  );
}
