"use client";

import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../lib/nav-primary-action";
import React, { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { useCart, dismissEarlierCartNotice } from "../lib/cart";
import { prefersReducedMotion, sheetShouldClose } from "../lib/buy-motion";
import { RollingCount, SwipeRow } from "./buy/motion";
import { bagCheckoutHref } from "../lib/bag-checkout";
import { EarlierCarts } from "./EarlierCarts";
import { CartVariantPicker } from "./buy/CartVariantPicker";
import { ProductImage } from "./ProductImage";
import { NavAction } from "./NavAction";

/** Currency is secondary to the amount on the cart's dark surface. */
function CartPrice({ value }: { value: number }) {
  return <span className="cart-reveal-price"><sup>UGX</sup>{" "}{value.toLocaleString()}</span>;
}

const subscribeHydration = () => () => {};
const clientReady = () => true;
const serverNotReady = () => false;
// Product/store pages can own a nav inside main. That page becomes inert and
// moves away with the reveal, so only an external nav can serve the open cart.
const navIsPresent = () => [...document.querySelectorAll("nav.customer-nav")].some((nav) => !nav.closest("main"));
function subscribeNavPresence(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

export interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onOpen?: () => void;
}

/**
 * The shopping bag: its items and their subtotal only. "Continue to delivery"
 * goes to /cart?step=delivery (see lib/bag-checkout.ts), which only ever checks out
 * this bag. Restaurant carts and earlier carts are never touched from here.
 */
export function CartDrawer({
  isOpen,
  onClose,
}: CartDrawerProps) {
  const router = useRouter();
  const {
    items,
    totalQuantity,
    selectedCount,
    subtotal,
    updateQuantity,
    removeItem,
  } = useCart();

  const portalReady = useSyncExternalStore(subscribeHydration, clientReady, serverNotReady);
  /** The product whose cart row has its options open (one at a time). */
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  const [dragY, setDragY] = useState(0);
  const [sheetH, setSheetH] = useState(640);
  const [dragPhase, setDragPhase] = useState<"idle" | "drag" | "settle">("idle");
  const drag = useRef({ y: 0, t: 0, vy: 0, origin: 0, active: false });

  // The "saved under Earlier carts" notice shows the next time the bag opens; closing the bag clears it.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (wasOpenRef.current && !isOpen) dismissEarlierCartNotice();
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  // The cart and its shared navigation own focus while the shopping page is revealed above it.
  useEffect(() => {
    if (!isOpen || !portalReady) return;

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const background = [...document.querySelectorAll<HTMLElement>("main, .customer-header")]
      .filter((element) => !element.closest(".marketplace-cart-layer"));
    const previousInert = background.map((element) => element.inert);
    background.forEach((element) => { element.inert = true; });
    drawerRef.current?.querySelector<HTMLButtonElement>(".cart-reveal-close")?.focus({ preventScroll: true });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); }
      if (event.key !== "Tab") return;
      const controls = [...document.querySelectorAll<HTMLElement>(
        ".marketplace-cart-layer.is-open button, .marketplace-cart-layer.is-open a[href], .marketplace-cart-layer.is-open select, .customer-nav button, .customer-nav a[href]",
      )].filter((element) => element.tabIndex >= 0 && !element.matches(":disabled") && !element.closest("[inert]") && element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement as HTMLElement))) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement as HTMLElement))) {
        event.preventDefault(); first?.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      background.forEach((element, index) => { element.inert = previousInert[index]!; });
      window.removeEventListener("keydown", handleKeyDown);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isOpen, portalReady]);

  // Next step: the Delivery screen of this bag's checkout.
  const proceedToCheckout = () => {
    if (selectedCount === 0) return;
    onClose();
    router.push(bagCheckoutHref("delivery"));
  };

  // Screens without the bottom nav (single store, product) keep the bag's own buttons.
  const navPresent = useSyncExternalStore(isOpen ? subscribeNavPresence : subscribeHydration, navIsPresent, serverNotReady);
  // While open, the drawer drives the bottom nav (which floats above it):
  // Home → Back (closes the bag), and the right capsule is this bag's next step.
  useRegisterNavBack(isOpen && navPresent, onClose, 2);
  useRegisterNavPrimaryAction(
    isOpen && navPresent
      ? {
          tone: "step",
          label: items.length > 0 ? "Continue to delivery" : "Continue shopping",
          icon: ArrowRight,
          disabled: items.length > 0 && selectedCount === 0,
          onClick: items.length > 0 ? proceedToCheckout : onClose,
        }
      : null,
    2,
  );
  useEffect(() => {
    if (!isOpen) return;
    document.documentElement.classList.add("peebee-cart-drawer-open");
    return () => document.documentElement.classList.remove("peebee-cart-drawer-open");
  }, [isOpen]);

  if (!portalReady || typeof document === "undefined") return null;

  const dim = !isOpen || dragPhase === "idle" ? 1 : Math.max(0, 1 - dragY / Math.max(1, sheetH));
  function pointerDown(event: React.PointerEvent, fromBody: boolean) {
    if ((event.target as HTMLElement).closest("button, a, input")) return;
    if (fromBody && (bodyRef.current?.scrollTop ?? 0) > 0) return;
    setSheetH(drawerRef.current?.offsetHeight || 640);
    drag.current = { y: event.clientY, t: performance.now(), vy: 0, origin: dragY, active: true };
    setDragPhase("drag");
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function pointerMove(event: React.PointerEvent) {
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
    if (prefersReducedMotion()) {
      setDragY(0);
      setDragPhase("idle");
      if (close) onClose();
      return;
    }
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

  const storeNames = [...new Set(items.map((line) => line.storeName).filter(Boolean))];
  const storeCount = new Set(items.map((line) => line.storeId)).size;
  const sourceLabel = storeCount === 1 && storeNames.length === 1 ? storeNames[0] : `${storeCount} store${storeCount === 1 ? "" : "s"}`;

  return createPortal(
    <div
      className={`menu-item-cart-layer marketplace-cart-layer${isOpen ? " is-open" : ""}`}
      aria-hidden={!isOpen}
      inert={!isOpen}
      style={{ ["--cart-dim" as string]: String(isOpen ? dim : 0) }}
    >
      <button type="button" className="menu-item-cart-layer__backdrop" aria-label="Return to shopping" tabIndex={-1} onClick={onClose} />
      <aside
        ref={drawerRef}
        className="menu-item-cart-drawer cart-reveal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="marketplace-cart-drawer-title"
        aria-owns={isOpen && navPresent ? "customer-primary-navigation" : undefined}
        style={dragStyle}
      >
        <header
          className="cart-reveal-heading"
          onPointerDown={(event) => pointerDown(event, false)}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerUp}
        >
          <div>
            <h2 id="marketplace-cart-drawer-title">My cart</h2>
            <p aria-live="polite">{totalQuantity > 0 ? `${totalQuantity} item${totalQuantity === 1 ? "" : "s"} from ${sourceLabel}` : "Cart is empty"}</p>
          </div>
          <button type="button" className="cart-reveal-close" aria-label="Close cart" onClick={onClose}>
            <ChevronDown size={26} aria-hidden />
          </button>
        </header>

        <div
          ref={bodyRef}
          className="cart-reveal-body"
          onPointerDown={(event) => pointerDown(event, true)}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerUp}
        >
          {items.length === 0 ? (
            <div className="cart-reveal-empty">
              <ShoppingBag size={48} aria-hidden />
              <h3>Your bag is empty</h3>
              <p>Explore fresh groceries, bakeries, electronics, and fashion boutiques to add items.</p>
              <button type="button" onClick={onClose}>Continue shopping <ArrowRight size={18} aria-hidden /></button>
              <EarlierCarts className="w-full pt-4 text-left" />
            </div>
          ) : (
            <>
              <EarlierCarts showList={false} />
              <ul className="cart-reveal-items">
                {items.map((line) => (
                  <SwipeRow key={line.id} id={line.id} label={line.title} onRemove={() => removeItem(line.id)}>
                    <div className="cart-reveal-row">
                      <div className="cart-reveal-image">
                        <ProductImage src={line.imageUrl} alt={line.title} category={line.category} className="h-full w-full" aspectRatio="square" />
                      </div>
                      <div className="cart-reveal-product">
                        <h3>{line.title}</h3>
                        {line.variantId && line.variantTitle ? (
                          <CartVariantPicker line={line} open={pickerFor === line.productId} onToggle={() => setPickerFor((cur) => cur === line.productId ? null : line.productId)} />
                        ) : line.storeName ? <p>{line.storeName}</p> : null}
                      </div>
                      <div className="cart-reveal-line-price"><CartPrice value={line.price * line.quantity} /></div>
                      <div className="field-box cart-reveal-quantity" role="group" aria-label={`Quantity of ${line.title}`}>
                        <button type="button" onClick={() => updateQuantity(line.id, -1)} aria-label={`Decrease quantity of ${line.title}`}><Minus size={18} aria-hidden /></button>
                        <span aria-live="polite"><RollingCount value={line.quantity} /></span>
                        <button type="button" onClick={() => updateQuantity(line.id, 1)} aria-label={`Increase quantity of ${line.title}`}><Plus size={18} aria-hidden /></button>
                      </div>
                      <button type="button" className="cart-reveal-remove" onClick={() => removeItem(line.id)} aria-label={`Remove ${line.title}`} title="Remove item"><Trash2 size={20} aria-hidden /></button>
                    </div>
                  </SwipeRow>
                ))}
              </ul>
              <div className="cart-reveal-links">
                <button type="button" onClick={onClose}><ArrowLeft size={21} aria-hidden /> Continue shopping</button>
                <Link href="/cart" onClick={onClose}>View full cart</Link>
              </div>
              <EarlierCarts showNotice={false} />
            </>
          )}
        </div>

        {items.length > 0 && (
          <footer className={`cart-reveal-footer${navPresent ? " has-shared-nav" : ""}`}>
            <div className="cart-reveal-subtotal">
              <span>Subtotal ({selectedCount} item{selectedCount === 1 ? "" : "s"})</span>
              <CartPrice value={subtotal} />
            </div>
            <p>Delivery calculated at checkout</p>
            {!navPresent && (
              <div className="customer-nav-shell cart-reveal-nav">
                <div className="customer-nav-anchor"><button type="button" className="customer-nav-anchor-button" aria-label="Back to shopping" onClick={onClose}><ChevronLeft aria-hidden /></button></div>
                <NavAction action={{ label: "Continue to delivery", icon: ArrowRight, disabled: selectedCount === 0, onClick: proceedToCheckout }} />
              </div>
            )}
          </footer>
        )}
      </aside>
    </div>,
    document.body,
  );
}

/**
 * Reusable floating or top-bar cart trigger icon button
 */
export function CartDrawerTrigger({
  onClick,
  className = "",
}: {
  onClick: () => void;
  className?: string;
}) {
  const { totalQuantity } = useCart();

  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card)/.9)] backdrop-blur-md text-ink shadow-sm hover:scale-105 active:scale-95 transition ${className}`}
      aria-label={`Open shopping cart, ${totalQuantity} items`}
    >
      <ShoppingBag className="h-5 w-5" />
      {totalQuantity > 0 && (
        <span className="absolute -top-1 -right-1 flex min-w-[20px] h-5 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-black text-ink-gold shadow-sm">
          <RollingCount value={totalQuantity} />
        </span>
      )}
    </button>
  );
}

/**
 * Sticky bottom pill bar (similar to food's bottom drawer bar)
 */
export function CartDrawerBottomBar({
  onOpen,
}: {
  onOpen: () => void;
}) {
  const { totalQuantity, total } = useCart();

  if (totalQuantity === 0) return null;

  return (
    <div className="fixed inset-x-4 bottom-4 z-40 mx-auto max-w-md animate-in slide-in-from-bottom duration-300">
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center justify-between rounded-full bg-ink px-5 py-3.5 text-cream shadow-2xl transition-transform active:scale-98 hover:bg-ink/90 cursor-pointer"
        aria-label={`Review bag, ${totalQuantity} items for UGX ${total.toLocaleString()}`}
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold text-xs font-black text-ink-gold">
            {totalQuantity}
          </span>
          <span className="text-xs font-bold">Review Bag</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm font-black text-gold">
            UGX {total.toLocaleString()}
          </span>
          <span className="text-xs font-bold text-white/80">View Cart →</span>
        </div>
      </button>
    </div>
  );
}
