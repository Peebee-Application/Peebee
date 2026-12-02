"use client";

import { Minus, Plus, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { addToCart, updateQuantity, useCart } from "../../lib/cart";
import { defaultVariant } from "../../lib/product-pricing";
import { MarketProductCard, type MarketProduct } from "../marketplace/MarketplaceUI";

/**
 * Laundry store: Peebee bags (every size), zipper covers and whatever else admins add. They are normal products in the
 * store set in Admin, so Add to cart, checkout, Slide to pay and delivery are the marketplace's own.
 */
export function LaundryStore({ storeId }: { storeId: string }) {
  const [products, setProducts] = useState<MarketProduct[] | null>(null);
  const [storeName, setStoreName] = useState("Peebee");
  const { items } = useCart();

  useEffect(() => {
    api.getMarketplaceStoreProducts(storeId).then((r) => setProducts(r.products as MarketProduct[])).catch(() => setProducts([]));
    api.getMarketplaceStore(storeId).then((r) => { const n = (r as { store?: { name?: string } })?.store?.name; if (n) setStoreName(n); }).catch(() => undefined);
  }, [storeId]);

  if (!products || products.length === 0) return null;

  const add = (p: MarketProduct) => {
    const v = defaultVariant(p);
    addToCart({
      productId: p.id, storeId, storeName, title: p.title, variantId: v?.id, variantTitle: v?.title,
      price: v?.price ?? p.price, compareAtPrice: (v ? v.compare_at_price : p.compare_at_price) || undefined,
      imageUrl: p.image_url || undefined, category: p.category_name || undefined, quantity: 1,
    });
  };

  return (
    <section aria-labelledby="lp-store">
      <div className="ph-section-heading"><h2 id="lp-store">Laundry store</h2><Link href={`/store/${encodeURIComponent(storeId)}`} className="text-ink-500">See all</Link></div>
      <p className="lp-store-sub">Buy a bag once and reuse it for every wash.</p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-6">
        {products.map((p) => {
          const line = items.find((i) => i.productId === p.id);
          return (
            <div key={p.id} className="min-w-0">
              <MarketProductCard product={p} fallbackCategory="Laundry" onAdd={() => add(p)} />
              {line && (
                <div className="lp-store-qty" aria-label={`${line.quantity} in cart`}>
                  <button type="button" aria-label={`One less ${p.title}`} onClick={() => updateQuantity(line.id, -1)}><Minus size={16} aria-hidden /></button>
                  <span>{line.quantity} in cart</span>
                  <button type="button" aria-label={`One more ${p.title}`} onClick={() => updateQuantity(line.id, 1)}><Plus size={16} aria-hidden /></button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {items.some((i) => i.storeId === storeId) && (
        <Link href="/cart" className="lp-store-cart"><ShoppingBag size={18} aria-hidden />Go to cart</Link>
      )}
    </section>
  );
}
