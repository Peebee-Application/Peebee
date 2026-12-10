"use client";

import type { FoodNearbyItem, MenuItem, RestaurantMenu } from "@peebee/shared";
import { demoFoodMenu } from "@peebee/shared/demo-food";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { cartOwnerId, useCartExpiryHours } from "./cart";
import { FOOD_CART_EVENT, foodCartDishCount, quickAddDishAlways, quickCartLines } from "./venue-home";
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
 * filled with their first choice), then plays the cart push reveal for that venue's cart.
 */
export function useFoodQuickAdd() {
  const expiryHours = useCartExpiryHours();
  const version = useCartVersion();
  const [push, setPush] = useState<{ restaurantId: string; lines: ReturnType<typeof quickCartLines> }>({ restaurantId: "", lines: [] });

  const countFor = useCallback((restaurantId: string, itemId: string) => {
    void version;
    return foodCartDishCount(cartOwnerId(), restaurantId, itemId);
  }, [version]);

  const add = useCallback((restaurant: { restaurantId: string; restaurantName: string }, item: MenuItem) => {
    const lineKey = quickAddDishAlways(cartOwnerId(), { id: restaurant.restaurantId, name: restaurant.restaurantName }, item, expiryHours);
    setPush({ restaurantId: restaurant.restaurantId, lines: quickCartLines(cartOwnerId(), restaurant.restaurantId) });
    triggerCartPushReveal(lineKey);
  }, [expiryHours]);

  return { add, countFor, pushLines: push.lines, pushRestaurantId: push.restaurantId };
}

const menuCache = new Map<string, Promise<RestaurantMenu | null>>();
function loadMenu(restaurantId: string): Promise<RestaurantMenu | null> {
  const demo = demoFoodMenu(restaurantId);
  if (demo) return Promise.resolve(demo as RestaurantMenu);
  let p = menuCache.get(restaurantId);
  if (!p) {
    p = api.getRestaurantMenu(restaurantId).catch(() => null);
    menuCache.set(restaurantId, p);
  }
  return p;
}

/** Eat home cards only know a nearby item; look its full menu item (with options) up before adding. */
export async function menuItemForNearby(item: FoodNearbyItem): Promise<MenuItem> {
  const menu = await loadMenu(item.restaurantId);
  const found = menu ? [...menu.categories.flatMap((c) => c.items), ...(menu.uncategorizedItems ?? [])].find((i) => i.id === item.id) : undefined;
  if (found) return found;
  // No menu available: add the dish as listed (no choices known).
  return {
    id: item.id, restaurant_id: item.restaurantId, name: item.name, price: item.price,
    photo_key: item.photoKey, updated_at: item.updatedAt ?? "", available: 1, options: [],
  } as unknown as MenuItem;
}
