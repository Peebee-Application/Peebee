"use client";
import { foodPrepLabel } from "../../lib/food-prep";
/* eslint-disable @next/next/no-img-element -- demo and blob photos, same as the food cards */

import { type MenuItem, type MenuItemBadge } from "@peebee/shared";
import { demoFoodPhotoPath } from "@peebee/shared/demo-food";
import { Check, Clock, Flame, Sparkles, Tag, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { dishScreenHref, venueCardPrice } from "../../lib/venue-home";
import "./eat-venue.css";

const BADGE: Record<MenuItemBadge, { label: string; Icon: typeof Flame }> = {
  trending: { label: "Popular", Icon: Flame },
  new: { label: "New", Icon: Sparkles },
  sale: { label: "Offer", Icon: Tag },
};

/** Photo for a dish: the demo photo, or the uploaded one (same rules as the food cards). */
export function useDishPhoto(item: MenuItem) {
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

/**
 * A signature dish card: full photo, a frosted (blurred photo copy) base under the text, prep time
 * top-left, badge top-right, then name, two lines of description, price and Add + (or Closed).
 */
export function SignatureCard({ item, restaurantId, restaurantName, open, added, onAdd }: {
  item: MenuItem;
  restaurantId: string;
  restaurantName: string;
  /** The venue is open; a closed venue (or a sold-out dish) shows a label instead of Add +. */
  open: boolean;
  added: boolean;
  onAdd: (item: MenuItem) => void;
}) {
  const photo = useDishPhoto(item);
  const price = venueCardPrice(item);
  const badge = item.badge ? BADGE[item.badge] : null;
  const soldOut = item.available !== 1;
  return (
    <article className="fvh-card">
      <Link href={dishScreenHref(restaurantId, item.id)} className="fvh-card__hit" aria-label={`${item.name} from ${restaurantName}`} />
      <span className={`fvh-card__media${photo ? "" : " is-empty"}`} aria-hidden="true">
        {photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : <UtensilsCrossed size={36} />}
      </span>
      {photo && <span className="fvh-card__frost" aria-hidden="true"><img className="fvh-card__frost-img" src={photo} alt="" loading="lazy" decoding="async" /></span>}
      {foodPrepLabel(item.prep_time_minutes) ? <span className="fvh-card__time"><Clock size={12} strokeWidth={2.4} aria-hidden="true" />{foodPrepLabel(item.prep_time_minutes)}</span> : null}
      {badge && <span className="fvh-card__badge"><badge.Icon size={11} strokeWidth={2.6} aria-hidden="true" />{badge.label}</span>}
      <span className="fvh-card__body">
        <h3 className="fvh-card__name">{item.name}</h3>
        {item.description && <span className="fvh-card__desc">{item.description}</span>}
        <span className="fvh-card__row">
          <span className="fvh-card__price"><small>{price.prefix}</small><b>{price.amount}</b></span>
          {!open || soldOut
            ? <span className="fvh-card__add" aria-disabled="true">{soldOut && open ? "Sold out" : "Closed"}</span>
            : <button type="button" className="fvh-card__add" data-added={added || undefined} onClick={() => onAdd(item)} aria-label={added ? `${item.name} added to cart` : `Add ${item.name}`}>
                {added ? <><Check size={14} strokeWidth={3} aria-hidden="true" />Added</> : <>Add<span aria-hidden="true">+</span></>}
              </button>}
        </span>
      </span>
    </article>
  );
}
