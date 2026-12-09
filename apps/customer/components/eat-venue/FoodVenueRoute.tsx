"use client";

import { useSearchParams } from "next/navigation";
import { FoodSubHome } from "../food/FoodSubHome";
import type { VenueType } from "../../lib/venue-home";
import { FoodVenueHome } from "./FoodVenueHome";

/** Not routed since the Eat cluster homes were reverted to FoodSubHome. Kept, with FoodVenueHome, for reuse on the provider venue pages. */
export function FoodVenueRoute({ type }: { type: VenueType }) {
  const view = useSearchParams().get("view");
  return view === "all" ? <FoodSubHome type={type} /> : <FoodVenueHome type={type} />;
}
