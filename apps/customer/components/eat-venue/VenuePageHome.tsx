"use client";
/* eslint-disable @next/next/no-img-element -- the venue's own photo (blob or demo), same as the food cards */

import type { MenuItem, Restaurant } from "@peebee/shared";
import { MessageCircle, Star, UtensilsCrossed, X } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import { useTranslate } from "../../lib/i18n";
import { useVenueScene } from "../../lib/use-venue-scene";
import { venueMenuHref, venueTagline, venueTypeLabel } from "../../lib/venue-page";
import "./eat-venue.css";
import { SignatureCard } from "./SignatureCard";

/** The venue name as the headline: two lines at most, shrinking a little for long names. */
function useFitTitle(text: string) {
  const ref = useRef<HTMLHeadingElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = 0;
    const fit = () => {
      el.style.fontSize = "";
      let size = parseFloat(getComputedStyle(el).fontSize);
      let guard = 0;
      while (el.scrollHeight > el.clientHeight + 1 && size > 22 && guard++ < 40) { size -= 1; el.style.fontSize = `${size}px`; }
    };
    fit();
    void document.fonts?.ready.then(fit);
    const box = el.parentElement;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (box.clientWidth !== width) { width = box.clientWidth; fit(); } });
    observer.observe(box);
    return () => observer.disconnect();
  }, [text]);
  return ref;
}

export type VenueEarlierCart = { count: number; onRestore: () => void; onDismiss: () => void };

/**
 * A venue's own page (restaurant, kitchen, street food, bakery, juice bar): one screen, no vertical scroll.
 * The venue's picture fills the casement; its type is the small gold label, its name the headline and its
 * tagline the line below; its signature dishes (or top dishes) sit in a snapping row above the dock. "See all"
 * opens the full menu; the cart, checkout and dish screens work from here as they did from the old storefront.
 */
export function VenuePageHome({ restaurant, dishes, source, rating, added, earlier, onAdd }: {
  restaurant: Restaurant;
  dishes: MenuItem[];
  source: "signature" | "top";
  /** "4.6" once the venue has dish ratings, else null. */
  rating: string | null;
  /** The dish just added to the cart (shows "Added" for a moment). */
  added: string | null;
  earlier: VenueEarlierCart | null;
  onAdd: (item: MenuItem) => void;
}) {
  const scene = useVenueScene(restaurant);
  const titleRef = useFitTitle(restaurant.name);
  const tagline = venueTagline(restaurant);
  const open = !!restaurant.is_open;
  const t = useTranslate();
  return (
    <section className="fvh fvh--venue" data-venue={restaurant.business_type ?? "restaurant"} aria-labelledby="fvh-title">
      {scene && <img key={scene} className="fvh__scene fvh__scene--fade" src={scene} alt="" aria-hidden="true" decoding="async" fetchPriority="high" />}
      <span className="fvh__wash" aria-hidden="true" />
      <header className="fvh__intro">
        <div className="fvh__top">
          <p className="fvh__label">
            {venueTypeLabel(restaurant.business_type)}
            <small>{rating && <><Star size={12} strokeWidth={2.6} fill="currentColor" aria-hidden="true" />{rating}</>}<span>{open ? "Open now" : "Closed"}</span></small>
          </p>
          {!restaurant.is_demo && <Link href={`/restaurants/${restaurant.id}/chat`} className="fvh__chat" aria-label={`${t("restaurant_chat")} ${restaurant.name}`}><MessageCircle size={20} aria-hidden="true" /></Link>}
        </div>
        <h1 id="fvh-title" ref={titleRef} className="fvh__title fvh__title--name">{restaurant.name}</h1>
        {tagline && <p className="fvh__sub">{tagline}</p>}
        {earlier && (
          <div className="fvh__earlier" role="status">
            <span>Earlier cart · {earlier.count} item{earlier.count === 1 ? "" : "s"}</span>
            <button type="button" onClick={earlier.onRestore}>Restore</button>
            <button type="button" onClick={earlier.onDismiss} aria-label="Dismiss earlier cart"><X size={14} aria-hidden="true" /></button>
          </div>
        )}
      </header>
      <div className="fvh__dishes">
        <div className="fvh__head">
          <h2>{source === "signature" ? "Signature Dishes" : "Popular Dishes"}</h2>
          <Link href={venueMenuHref(restaurant.id)} className="fvh__all">See all</Link>
        </div>
        {dishes.length === 0
          ? <Link href={venueMenuHref(restaurant.id)} className="fvh__empty"><UtensilsCrossed size={20} aria-hidden="true" />See the full menu</Link>
          : <div className="fvh__rail" role="list" aria-label={source === "signature" ? "Signature dishes" : "Popular dishes"}>
              {dishes.map((item) => <div role="listitem" key={item.id} className="fvh__slot"><SignatureCard item={item} restaurantId={restaurant.id} restaurantName={restaurant.name} open={open} onAdd={onAdd} added={added === item.id} /></div>)}
            </div>}
      </div>
    </section>
  );
}
