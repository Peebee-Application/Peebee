"use client";

import type { MenuItem, RestaurantMenu } from "@peebee/shared";
import { demoFoodMenu } from "@peebee/shared/demo-food";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { createNearbyMenuLookup } from "./food-nearby-menu";
import { cartOwnerId, useCartExpiryHours } from "./cart";
import { FOOD_CART_EVENT, foodCartDishCount, quickAddListDish, quickCartLines } from "./venue-home";
import { triggerCartPushReveal } from "../components/cart-push/CartPushReveal";

/** Re-reads on mount, on our own writes, when the tab regains focus and on back/forward restores. */
function useCartVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(FOOD_CART_EVENT, bump);
    window.addEventListener("focus", bump);
    window.addEventListener("pageshow", bump);
    document.addEventListener("visibilitychange", bump);
    return () => {
      window.removeEventListener(FOOD_CART_EVENT, bump);
      window.removeEventListener("focus", bump);
      window.removeEventListener("pageshow", bump);
      document.removeEventListener("visibilitychange", bump);
    };
  }, []);
  return version;
}

/**
 * Shared quick add for Eat list cards: adds one portion to that venue's Eat cart (required choices
 * open the dish page), then plays the cart push reveal only for items actually added.
 */
export function useFoodQuickAdd() {
  const router = useRouter();
  const expiryHours = useCartExpiryHours();
  const version = useCartVersion();
  const [push, setPush] = useState<{ restaurantId: string; lines: ReturnType<typeof quickCartLines> }>({ restaurantId: "", lines: [] });

  const countFor = useCallback((restaurantId: string, itemId: string) => {
    void version;
    return foodCartDishCount(cartOwnerId(), restaurantId, itemId);
  }, [version]);

  const add = useCallback((restaurant: { restaurantId: string; restaurantName: string }, item: MenuItem) => {
    const result = quickAddListDish(cartOwnerId(), { id: restaurant.restaurantId, name: restaurant.restaurantName }, item, expiryHours);
    if ("href" in result) { router.push(result.href); return; }
    setPush({ restaurantId: restaurant.restaurantId, lines: quickCartLines(cartOwnerId(), restaurant.restaurantId) });
    triggerCartPushReveal(result.lineKey);
  }, [expiryHours, router]);

  return { add, countFor, pushLines: push.lines, pushRestaurantId: push.restaurantId };
}

export const menuItemForNearby = createNearbyMenuLookup((id) => {
  const demo = demoFoodMenu(id);
  return demo ? Promise.resolve(demo as RestaurantMenu) : api.getRestaurantMenu(id);
});
