"use client";

import type { Restaurant } from "@peebee/shared";
import { demoRestaurantPhotoPath } from "@peebee/shared/demo-food";
import { useEffect, useState } from "react";
import { api } from "./api";
import { useResolvedTheme } from "./theme";
import { useVenueBackground } from "./use-venue-background";
import { venueGenericScene } from "./venue-page";

/** How long a venue with an uploaded background waits for it before showing its cover instead. */
const BACKGROUND_WAIT_MS = 1500;
const EMPTY_VENUE = { id: "" } as Pick<Restaurant, "id" | "business_type" | "is_demo" | "cover_key" | "background_key" | "background_dark_key">;

/**
 * The picture behind a venue's page, always the venue's own when it has one:
 *   1. its uploaded background (food app → Venue background): the evening photo in dark mode when there is one, else the daytime photo;
 *   2. its cover (the API falls back to a dish photo when no cover was uploaded);
 *   3. only when it has no image at all, a generic scene for its type.
 * `null` while the picture is still being chosen, so the page never flashes a different one first.
 */
export function useVenueScene(venue: Pick<Restaurant, "id" | "business_type" | "is_demo" | "cover_key" | "background_key" | "background_dark_key"> | null | undefined): string | null {
  const restaurant = venue ?? EMPTY_VENUE;
  const dark = useResolvedTheme() === "dark";
  const background = useVenueBackground(restaurant);
  const hasBackground = !!(restaurant.background_key || restaurant.background_dark_key);
  const [waitedFor, setWaitedFor] = useState<string | null>(null);
  useEffect(() => {
    if (!hasBackground) return;
    const timer = setTimeout(() => setWaitedFor(restaurant.id), BACKGROUND_WAIT_MS);
    return () => clearTimeout(timer);
  }, [restaurant.id, hasBackground]);
  const waited = waitedFor === restaurant.id;

  const demoCover = restaurant.is_demo ? demoRestaurantPhotoPath(restaurant.id) ?? null : null;
  const [cover, setCover] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (demoCover) return;
    let live = true, url: string | undefined;
    if (!restaurant.id) return;
    api.restaurantCoverBlob(restaurant.id, restaurant.cover_key ?? "menu-fallback")
      .then((blob) => { if (!live) return; if (blob.type.startsWith("image/")) { url = URL.createObjectURL(blob); setCover({ id: restaurant.id, url }); } else setCover({ id: restaurant.id, url: null }); })
      .catch(() => { if (live) setCover({ id: restaurant.id, url: null }); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [restaurant.id, restaurant.cover_key, demoCover]);

  if (background) return background;
  if (hasBackground && !waited) return null;
  if (demoCover) return demoCover;
  if (!cover || cover.id !== restaurant.id) return null;
  return cover.url ?? venueGenericScene(restaurant.business_type, dark);
}
