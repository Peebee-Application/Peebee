import { Suspense } from "react";
import { FoodVenueRoute } from "../../components/eat-venue/FoodVenueRoute";

export const metadata = { title: "Street Food | Peebee" };

export default function StreetfoodPage() {
  return <Suspense fallback={null}><FoodVenueRoute type="street_food" /></Suspense>;
}
