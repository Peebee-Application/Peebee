"use client";

import type { Restaurant } from "@peebee/shared";
import { useEffect, useState } from "react";
import { api } from "./api";
import { useResolvedTheme } from "./theme";

/**
 * The venue's own background scene for its storefront (food app → Venue background):
 * the evening photo in dark mode when there is one, otherwise the daytime photo.
 * Null when the venue has none, so the page keeps its cover.
 */
export function useVenueBackground(restaurant: Pick<Restaurant, "id" | "background_key" | "background_dark_key"> | null | undefined): string | undefined {
  const theme = useResolvedTheme();
  const variant: "light" | "dark" | null = !restaurant ? null : theme === "dark" && restaurant.background_dark_key ? "dark" : restaurant.background_key ? "light" : null;
  const key = variant === "dark" ? restaurant?.background_dark_key : restaurant?.background_key;
  const id = restaurant?.id;
  const [image, setImage] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (!id || !variant || !key) return;
    let live = true, url: string | undefined;
    api.restaurantBackgroundBlob(id, variant, key).then((blob) => { if (!live || !blob.type.startsWith("image/")) return; url = URL.createObjectURL(blob); setImage({ key, url }); }).catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [id, variant, key]);
  return image && image.key === key ? image.url : undefined;
}
