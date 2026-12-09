import { Suspense } from "react";
import { FoodVenueRoute } from "../../components/eat-venue/FoodVenueRoute";

export const metadata = { title: "Restaurants | Peebee" };

export default function RestaurantsPage() {
  return <Suspense fallback={null}><FoodVenueRoute type="restaurant" /></Suspense>;
}
