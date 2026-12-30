"use client";

import { AlertTriangle, ArrowRight, ChevronRight, ShieldCheck, Sparkles, Store, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { addToCart, useCart, type CartItem } from "../../lib/cart";
import { addMakesNewDelivery, cartStops } from "../../lib/buy-redesign";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { formatDistanceKm } from "../../lib/location";
import { BottomDrawer } from "../BottomDrawer";
import { PushLink } from "./motion";
import "../../app/buy-redesign.css";

const ugx = (n: number) => `UGX ${Math.round(n).toLocaleString("en-UG")}`;

export function BuyTitleRow({ title, id }: { title: string; id?: string }) {
  return (
    <div className="buyx-title">
      <h1 id={id} tabIndex={-1} className="outline-none">{title}</h1>
      <Link href="/shoplist" className="buyx-qpill">Quick List<Sparkles size={15} strokeWidth={2.4} aria-hidden /></Link>
    </div>
  );
}

/** Three equal photo cards in one row (Groceries: Supermarkets, Retail Shops, Markets; Hardware: Building, Tools, Garden). */
export function BuyThreeCards({ cards }: { cards: Array<{ key: string; label: string; image: string; href: string }> }) {
  if (cards.length === 0) return null;
  return (
    <nav className="buyx-g3" aria-label="Sections">
      {cards.map((c) => (
        <PushLink key={c.key} href={c.href} className="buyx-gcard">
          <img src={c.image} alt="" loading="eager" />
          <b>{c.label}</b>
        </PushLink>
      ))}
    </nav>
  );
}

export function BuySection({ title, href, children, label, count }: { title: ReactNode; href?: string; children: ReactNode; label?: string; count?: string }) {
  return (
    <section className="buyx-sec" aria-label={label ?? (typeof title === "string" ? title : undefined)}>
      <div className="buyx-sh">
        <h2>{title}</h2>
        {href ? <PushLink href={href}>See all<ChevronRight size={16} strokeWidth={2.4} aria-hidden /></PushLink> : count ? <span className="buyx-cnt">{count}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** Admin-driven hero products (source title with its icon), big cards in a snap row. */
export function BuyHeroRow({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <section className="buyx-dhero" aria-label={title}>
      <div className="buyx-dhero__lab">
        <div className="buyx-srcl"><span className="buyx-srcl__bx"><Icon size={20} strokeWidth={2.4} aria-hidden /></span><h2>{title}</h2></div>
      </div>
      <div className="buyx-row" role="list">{children}</div>
    </section>
  );
}

export type BuyNearStore = { id: string; name: string; image?: string | null; open?: boolean; distanceKm?: number | null; line?: string; href?: string };
export function BuyNearList({ stores }: { stores: BuyNearStore[] }) {
  return (
    <div className="buyx-near">
      {stores.map((s) => (
        <PushLink key={s.id} href={s.href ?? `/store/${s.id}`} className="buyx-nc">
          <span className="buyx-nc__img">{s.image ? <img src={s.image} alt="" loading="lazy" /> : <Store className="h-6 w-6" aria-hidden />}</span>
          <span className="buyx-nc__b">
            <b className="buyx-nc__t">{s.name}</b>
            <span className="buyx-nc__m">
              <span className={s.open === false ? "buyx-closed" : "buyx-open"}>{s.open === false ? "Closed" : "Open"}</span>
              {s.distanceKm != null && <span> · {formatDistanceKm(s.distanceKm)} away</span>}
            </span>
            {s.line && <span className="buyx-nc__m">{s.line}</span>}
          </span>
        </PushLink>
      ))}
    </div>
  );
}

export function BuyTrust() {
  return <p className="buyx-trust"><ShieldCheck size={15} strokeWidth={2.4} aria-hidden />Shops are paid only after you receive your order</p>;
}

type AddLine = Omit<CartItem, "id" | "quantity" | "selected"> & { quantity?: number };

/**
 * Adds to the cart, but when the item comes from a different pickup location than what is already in the cart,
 * a bottom sheet first explains it becomes a separate delivery (one rider per pickup).
 */
export function useMultiCartGuard() {
  const cart = useCart();
  const [pending, setPending] = useState<{ line: AddLine; resolve: (ok: boolean) => void } | null>(null);
  const stops = cartStops(cart.items.map((i) => ({ storeId: i.storeId, storeName: i.storeName, quantity: i.quantity, price: i.price, selected: i.selected })));
  const add = useCallback((line: AddLine): Promise<boolean> => {
    if (!addMakesNewDelivery(stops, line.storeId)) { addToCart(line); return Promise.resolve(true); }
    return new Promise<boolean>((resolve) => setPending({ line, resolve }));
  }, [stops]);
  const close = (ok: boolean) => {
    if (!pending) return;
    if (ok) addToCart(pending.line);
    pending.resolve(ok);
    setPending(null);
  };
  useRegisterNavPrimaryAction(pending ? { label: "Add anyway", tone: "gold", companion: { label: "Cancel", onClick: () => close(false) }, onClick: () => close(true) } : null, 6);
  const sheet = (
    <BottomDrawer isOpen={pending != null} onClose={() => close(false)} title="Second delivery">
      <div className="buyx-multicart__warn">
        <AlertTriangle size={20} aria-hidden />
        <p className="text-[14px] font-semibold">{pending?.line.storeName ?? "This shop"} is a different pickup, so it comes as a separate delivery with its own fee.</p>
      </div>
      <div className="buyx-multicart__stops">
        {stops.map((s) => (
          <div key={s.storeId} className="buyx-multicart__stop"><span>{s.storeName}</span><span>{ugx(s.subtotal)}</span></div>
        ))}
        {pending && <div className="buyx-multicart__stop" style={{ boxShadow: "0 0 0 1.5px var(--bx-gold)" }}><span>{pending.line.storeName ?? "New shop"}</span><span>{ugx(pending.line.price * (pending.line.quantity ?? 1))}</span></div>}
      </div>
    </BottomDrawer>
  );
  return { add, sheet };
}

export function BuyCategoryCards({ items }: { items: Array<{ key: string; label: string; count?: number; image?: string | null; href: string; tone?: [string, string] }> }) {
  return (
    <div className="buyx-ccards">
      {items.map((c, i) => {
        const tone = c.tone ?? CATEGORY_TONES[i % CATEGORY_TONES.length]!;
        return (
          <PushLink key={c.key} href={c.href} className="buyx-ccard" style={{ ["--tl" as string]: tone[0], ["--td" as string]: tone[1] }}>
            <span className="buyx-ccard__tx">
              <b>{c.label}</b>
              {c.count != null && <small>{c.count} item{c.count === 1 ? "" : "s"}</small>}
              <span className="buyx-ccard__go"><ArrowRight size={14} strokeWidth={2.6} aria-hidden /></span>
            </span>
            {c.image && <img src={c.image} alt="" loading="lazy" />}
          </PushLink>
        );
      })}
    </div>
  );
}
export const CATEGORY_TONES: Array<[string, string]> = [
  ["#E8F5E1", "#1E3A18"], ["#F1F6D8", "#2C3414"], ["#F6EEDC", "#3A2F17"], ["#FDF3E1", "#3A2C12"],
  ["#FBE6E3", "#3D1C18"], ["#E2EFF6", "#13293A"], ["#F8ECDD", "#3A2816"], ["#FBF6D9", "#38321A"],
];

export function BuyCategoryIcons({ items, activeKey, onPick }: { items: Array<{ key: string; label: string; image?: string | null }>; activeKey?: string; onPick: (key: string) => void }) {
  return (
    <div className="buyx-cats">
      {items.map((c) => (
        <button key={c.key} type="button" className={`buyx-cat${activeKey === c.key ? " is-on" : ""}`} aria-pressed={activeKey === c.key} onClick={() => onPick(c.key)}>
          <span className="buyx-cat__ci">{c.image && <img src={c.image} alt="" loading="lazy" />}</span>
          <span>{c.label}</span>
        </button>
      ))}
    </div>
  );
}
