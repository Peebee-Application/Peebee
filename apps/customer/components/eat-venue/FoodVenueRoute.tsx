"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { FoodSubHome } from "../food/FoodSubHome";
import type { VenueType } from "../../lib/venue-home";
import { FoodVenueHome } from "./FoodVenueHome";

/** /restaurants, /kitchens, /streetfood, /bakeries: the single-screen venue home, or the full list ("See all" → ?view=all). */
export function FoodVenueRoute({ type }: { type: VenueType }) {
  const view = useSearchParams().get("view");
  const pathname = usePathname();
  return view === "all" ? <FoodSubHome type={type} backHref={pathname} /> : <FoodVenueHome type={type} />;
}
