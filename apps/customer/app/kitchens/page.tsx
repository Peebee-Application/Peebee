import { Suspense } from "react";
import { FoodVenueRoute } from "../../components/eat-venue/FoodVenueRoute";

export const metadata = { title: "Kitchens | Peebee" };

export default function KitchensPage() {
  return <Suspense fallback={null}><FoodVenueRoute type="kitchen" /></Suspense>;
}
