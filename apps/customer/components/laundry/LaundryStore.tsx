"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { MarketProductCard, type MarketProduct } from "../marketplace/MarketplaceUI";

/**
 * Laundry store teaser on the laundry home. Bags and zipper covers are ordinary Buy products:
 * the card opens the product page (variation sheet, add to cart, checkout, Slide to pay).
 */
export function LaundryStore({ storeId }: { storeId: string }) {
  const router = useRouter();
  const [products, setProducts] = useState<MarketProduct[] | null>(null);

  useEffect(() => {
    api.getMarketplaceStoreProducts(storeId).then((r) => setProducts(r.products as MarketProduct[])).catch(() => setProducts([]));
  }, [storeId]);

  if (!products || products.length === 0) return null;

  return (
    <section aria-labelledby="lp-store">
      <div className="ph-section-heading">
        <h2 id="lp-store">Laundry store</h2>
        <button type="button" className="text-ink-500" onClick={() => router.push(`/store/${encodeURIComponent(storeId)}`)}>See all</button>
      </div>
      <p className="lp-store-sub">Buy a bag once and reuse it for every wash.</p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-6">
        {products.map((p) => (
          <div key={p.id} className="min-w-0">
            <MarketProductCard product={p} fallbackCategory="Laundry" onAdd={() => router.push(`/product/${encodeURIComponent(p.id)}`)} />
          </div>
        ))}
      </div>
    </section>
  );
}
