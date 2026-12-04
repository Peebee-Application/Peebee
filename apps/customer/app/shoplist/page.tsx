import { StandaloneShoplist } from "../../components/StandaloneBooking";

export const metadata = { title: "Shopping list | Peebee" };

export default function ShoplistPage() {
  return (
    <div className="mx-auto max-w-lg px-5 pt-6">
      <h1 className="page-title">Your list</h1>
      <StandaloneShoplist />
    </div>
  );
}
