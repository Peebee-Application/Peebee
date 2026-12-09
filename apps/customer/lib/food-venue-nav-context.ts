"use client";

import type { FoodBusinessType } from "@peebee/shared";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

type Context = { venueId: string; type: FoodBusinessType };
let current: Context | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function publish(value: Context | null) { current = value; listeners.forEach((listener) => listener()); }

/** Every venue lives at /restaurants/:id (and its dishes under it), whichever its type. */
export function venueIdFromPath(pathname: string): string | null {
  const match = /^\/restaurants\/([^/]+)(?:\/|$)/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

/** A venue page says which type of venue it is, so the Eat dock can light that type's tab. */
export function useRegisterFoodVenueNavType(venueId: string, type: string | null | undefined) {
  const known = type === "kitchen" || type === "street_food" || type === "bakery" || type === "juices" ? type : type ? "restaurant" : null;
  useEffect(() => {
    if (!known) return;
    const value: Context = { venueId, type: known };
    publish(value);
    return () => { if (current === value) publish(null); };
  }, [venueId, known]);
}

/** The Eat dock tab for the venue on screen (null when the screen isn't a venue's, or its type isn't known yet). */
export function useFoodVenueNavType(): FoodBusinessType | null {
  const pathname = usePathname();
  const context = useSyncExternalStore(subscribe, () => current, () => null);
  const venueId = venueIdFromPath(pathname);
  return context && venueId && context.venueId === venueId ? context.type : null;
}
