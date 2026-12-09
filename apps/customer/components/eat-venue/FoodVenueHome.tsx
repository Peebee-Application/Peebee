"use client";
/* eslint-disable @next/next/no-img-element -- scene, demo and blob photos, same as the food cards */

import { type FoodSignatureDish, type MenuItem, type MenuItemBadge } from "@peebee/shared";
import { demoFoodPhotoPath } from "@peebee/shared/demo-food";
import { Check, Clock, Flame, Sparkles, Tag, UtensilsCrossed } from "lucide-react";
import localFont from "next/font/local";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { cartOwnerId, useCartExpiryHours } from "../../lib/cart";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { useResolvedTheme } from "../../lib/theme";
import "./eat-venue.css";
import { VENUE_COPY, dishScreenHref, quickAddDish, venueCardPrice, type VenueType } from "../../lib/venue-home";

const display = localFont({ src: "../../lib/fonts/playfair-display/playfair-display-latin.woff2", weight: "600 800", style: "normal", display: "swap", variable: "--font-venue-display" });

const BADGE: Record<MenuItemBadge, { label: string; Icon: typeof Flame }> = {
  trending: { label: "Popular", Icon: Flame },
  new: { label: "New", Icon: Sparkles },
  sale: { label: "Offer", Icon: Tag },
};

/** Photo for a dish: the demo photo, or the uploaded one (same rules as the food cards). */
function useDishPhoto(item: MenuItem) {
  const demo = demoFoodPhotoPath(item.id);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (demo || !item.photo_key) return;
    let live = true, objectUrl: string | null = null;
    const rev = item.updated_at ? Date.parse(item.updated_at.includes("T") ? item.updated_at : item.updated_at.replace(" ", "T") + "Z") : undefined;
    api.menuItemPhotoBlob(item.id, rev).then((blob) => { if (!live || !blob.type.startsWith("image/")) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }).catch(() => {});
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [item.id, item.photo_key, item.updated_at, demo]);
  return demo ?? (item.photo_key ? url : null);
}

function SignatureCard({ dish, onAdd, added }: { dish: FoodSignatureDish; onAdd: (dish: FoodSignatureDish) => void; added: boolean }) {
  const { item, restaurant } = dish;
  const photo = useDishPhoto(item);
  const price = venueCardPrice(item);
  const badge = item.badge ? BADGE[item.badge] : null;
  const closed = !restaurant.is_open;
  return (
    <article className="fvh-card">
      <Link href={dishScreenHref(restaurant.id, item.id)} className="fvh-card__hit" aria-label={`${item.name} from ${restaurant.name}`} />
      <span className={`fvh-card__media${photo ? "" : " is-empty"}`} aria-hidden="true">
        {photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : <UtensilsCrossed size={36} />}
      </span>
      {photo && <span className="fvh-card__frost" aria-hidden="true"><img className="fvh-card__frost-img" src={photo} alt="" loading="lazy" decoding="async" /></span>}
      {item.prep_time_minutes ? <span className="fvh-card__time"><Clock size={12} strokeWidth={2.4} aria-hidden="true" />{item.prep_time_minutes} min</span> : null}
      {badge && <span className="fvh-card__badge"><badge.Icon size={11} strokeWidth={2.6} aria-hidden="true" />{badge.label}</span>}
      <span className="fvh-card__body">
        <h3 className="fvh-card__name">{item.name}</h3>
        {item.description && <span className="fvh-card__desc">{item.description}</span>}
        <span className="fvh-card__row">
          <span className="fvh-card__price"><small>{price.prefix}</small><b>{price.amount}</b></span>
          {closed
            ? <span className="fvh-card__add" aria-disabled="true">Closed</span>
            : <button type="button" className="fvh-card__add" data-added={added || undefined} onClick={() => onAdd(dish)} aria-label={added ? `${item.name} added to cart` : `Add ${item.name}`}>
                {added ? <><Check size={14} strokeWidth={3} aria-hidden="true" />Added</> : <>Add<span aria-hidden="true">+</span></>}
              </button>}
        </span>
      </span>
    </article>
  );
}

/**
 * Eat venue home (Restaurant, Kitchen, Street food, Bakery): one screen, no vertical
 * scroll. A full-bleed scene behind the casement, a gold label and display headline at
 * the top, and the venue type's signature dishes in a snapping row above the dock.
 */
export function FoodVenueHome({ type }: { type: VenueType }) {
  const router = useRouter();
  useRegisterNavBack(true, () => router.push("/food"));
  const copy = VENUE_COPY[type];
  const theme = useResolvedTheme();
  const expiryHours = useCartExpiryHours();
  const [dishes, setDishes] = useState<FoodSignatureDish[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    api.foodSignatureDishes(type).then((res) => { if (live) setDishes(res.dishes); }).catch(() => { if (live) { setFailed(true); setDishes([]); } });
    return () => { live = false; };
  }, [type]);
  useEffect(() => () => { if (addedTimer.current) clearTimeout(addedTimer.current); }, []);

  function add(dish: FoodSignatureDish) {
    const result = quickAddDish(cartOwnerId(), dish.restaurant, dish.item, expiryHours);
    if (result === "open") { router.push(dishScreenHref(dish.restaurant.id, dish.item.id)); return; }
    setAdded(dish.item.id);
    if (addedTimer.current) clearTimeout(addedTimer.current);
    addedTimer.current = setTimeout(() => setAdded(null), 1800);
  }

  return (
    <section className={`fvh ${display.variable}`} data-venue={type} aria-labelledby="fvh-title">
      <img className="fvh__scene" src={theme === "dark" ? copy.scene.dark : copy.scene.light} alt="" aria-hidden="true" decoding="async" fetchPriority="high" />
      <span className="fvh__wash" aria-hidden="true" />
      <header className="fvh__intro">
        <p className="fvh__label">{copy.label}</p>
        <h1 id="fvh-title" className="fvh__title"><span>{copy.headline[0]}</span> <span>{copy.headline[1]}</span></h1>
        <p className="fvh__sub">{copy.sub}</p>
      </header>
      <div className="fvh__dishes">
        <div className="fvh__head">
          <h2>Signature Dishes</h2>
          <Link href={copy.listHref} className="fvh__all">See all</Link>
        </div>
        {dishes === null
          ? <div className="fvh__rail" aria-hidden="true">{[0, 1, 2].map((i) => <span key={i} className="fvh-card fvh-card--ghost" />)}</div>
          : dishes.length === 0
            ? <Link href={copy.listHref} className="fvh__empty"><UtensilsCrossed size={20} aria-hidden="true" />{failed ? "Browse every place" : "No signature dishes yet · Browse places"}</Link>
            : <div className="fvh__rail" role="list" aria-label="Signature dishes">{dishes.map((dish) => <div role="listitem" key={dish.item.id} className="fvh__slot"><SignatureCard dish={dish} onAdd={add} added={added === dish.item.id} /></div>)}</div>}
      </div>
    </section>
  );
}
