"use client";
/* eslint-disable @next/next/no-img-element -- scene photo, same as the food cards */

import { type FoodSignatureDish } from "@peebee/shared";
import { UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { cartOwnerId, useCartExpiryHours } from "../../lib/cart";
import { CartPushProvider, triggerCartPushReveal } from "../cart-push/CartPushReveal";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { goUpFromModule } from "../../lib/nav-up";
import { useResolvedTheme } from "../../lib/theme";
import "./eat-venue.css";
import { VENUE_COPY, dishScreenHref, quickAddDish, quickCartLines, type VenueType } from "../../lib/venue-home";
import { SignatureCard, useDishPhoto } from "./SignatureCard";

function CartThumb({ dish }: { dish?: FoodSignatureDish }) {
  const photo = useDishPhoto(dish?.item ?? ({ id: "", photo_key: null } as FoodSignatureDish["item"]));
  return photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : <span className="cart-push-photo-empty" aria-hidden />;
}

/**
 * Eat venue home (Restaurant, Kitchen, Street food, Bakery): one screen, no vertical
 * scroll. A full-bleed scene behind the casement, a gold label and display headline at
 * the top, and the venue type's signature dishes in a snapping row above the dock.
 */
export function FoodVenueHome({ type }: { type: VenueType }) {
  const router = useRouter();
  useRegisterNavBack(true, () => goUpFromModule(router, window.location.pathname));
  const copy = VENUE_COPY[type];
  const theme = useResolvedTheme();
  const expiryHours = useCartExpiryHours();
  const [dishes, setDishes] = useState<FoodSignatureDish[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [pushLines, setPushLines] = useState<ReturnType<typeof quickCartLines>>([]);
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
    setPushLines(quickCartLines(cartOwnerId(), dish.restaurant.id));
    triggerCartPushReveal(`${dish.item.id}:`);
    setAdded(dish.item.id);
    if (addedTimer.current) clearTimeout(addedTimer.current);
    addedTimer.current = setTimeout(() => setAdded(null), 1800);
  }

  return (
    <CartPushProvider
      lines={pushLines.map((row) => ({ key: row.key, name: row.name, unitPrice: row.unitPrice, quantity: row.quantity, choiceNames: row.choiceNames }))}
      renderPhoto={(line) => <CartThumb dish={dishes?.find((d) => pushLines.find((row) => row.key === line.key)?.menuItemId === d.item.id)} />}
    >
    <section className="fvh" data-venue={type} aria-labelledby="fvh-title">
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
            : <div className="fvh__rail" role="list" aria-label="Signature dishes">{dishes.map((dish) => <div role="listitem" key={dish.item.id} className="fvh__slot"><SignatureCard item={dish.item} restaurantId={dish.restaurant.id} restaurantName={dish.restaurant.name} open={!!dish.restaurant.is_open} onAdd={() => add(dish)} added={added === dish.item.id} /></div>)}</div>}
      </div>
    </section>
    </CartPushProvider>
  );
}
