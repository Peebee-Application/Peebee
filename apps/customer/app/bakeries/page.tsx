import { Suspense } from "react";
import { FoodVenueRoute } from "../../components/eat-venue/FoodVenueRoute";

export const metadata = { title: "Bakeries | Peebee" };

export default function BakeriesPage() {
  return <Suspense fallback={null}><FoodVenueRoute type="bakery" /></Suspense>;
}
