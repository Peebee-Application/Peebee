"use client";

import type { ProductOption, ProductVariationSettings } from "@peebee/shared";
import { Check, Loader2, Plus, ShoppingBag } from "lucide-react";
import { useState, type ReactNode } from "react";
import "../../app/shopping-collection.css";
import "../../app/buy-redesign.css";
import { productPricing, type MarketVariant } from "../../lib/product-pricing";
import { ProductImage } from "../ProductImage";
import { ProductCardTitle } from "../marketplace/ProductCardTitle";
import { PushLink } from "./motion";
import { ProductFlipCard } from "./ProductFlipCard";

export type BuyCardProduct = {
  id: string;
  title: string;
  price: number;
  compare_at_price?: number | null;
  image_url?: string | null;
  category_name?: string | null;
  badge?: string | null;
  description?: string | null;
  variants?: MarketVariant[] | null;
  options?: ProductOption[] | null;
  inventory_quantity?: number | null;
  store_name?: string | null;
};

export type BuyCardFrontState = { busy: boolean; done: boolean; onTrigger: (e: React.MouseEvent) => void };

/** Badge text for a card: an explicit tag wins, then a real discount, then the product's own badge. */
export function buyCardBadge(product: Pick<BuyCardProduct, "price" | "compare_at_price" | "badge">, tag?: string | null): string | null {
  if (tag) return tag;
  const pricing = productPricing({ price: product.price, compare_at_price: product.compare_at_price ?? null });
  if (pricing.discount >= 5) return `-${pricing.discount}%`;
  return product.badge || null;
}

/** The front face shared by every Buy product card: full-bleed photo, darkened blur fade, name, store, UGX price and the corner plus. */
export function BuyCardFront({
  product, size = "compact", tag, tagTone = "gold", inCart = 0, addLabel, href, fallbackCategory, state, plusLabel, priceOverride,
}: {
  product: BuyCardProduct;
  size?: "compact" | "featured";
  tag?: string | null;
  tagTone?: "gold" | "dark" | "plain";
  inCart?: number;
  /** Featured panel cards read "+ Add". */
  addLabel?: string;
  href?: string;
  fallbackCategory?: string;
  state: BuyCardFrontState;
  plusLabel?: string;
  priceOverride?: { price: number; compareAt: number | null } | null;
}) {
  const pricing = productPricing({ price: product.price, compare_at_price: product.compare_at_price ?? null, variants: product.variants ?? null });
  const price = priceOverride ? priceOverride.price : pricing.price;
  const compareAt = priceOverride ? (priceOverride.compareAt != null && priceOverride.compareAt > priceOverride.price ? priceOverride.compareAt : null) : pricing.compareAt;
  const badge = inCart > 0 ? null : buyCardBadge(product, tag);
  const link = href ?? `/product/${product.id}`;
  const { busy, done, onTrigger } = state;
  return (
    <article
      data-product-source={product.id}
      data-card-size={size}
      className={`market-product-card market-product-card--photo buyx-card ${size === "featured" ? "is-featured" : "is-compact"}${addLabel ? " has-add-label" : ""} buy-press`}
    >
      <PushLink href={link} className="market-product-card__photo-link group">
        <div className="market-product-card__photo">
          <ProductImage src={product.image_url} alt={product.title} category={product.category_name || fallbackCategory} className="h-full w-full object-cover" blurBase />
        </div>
        {inCart > 0 ? (
          <span className="market-product-card__badge buyx-card__badge is-gold"><ShoppingBag className="h-3 w-3" aria-hidden />In cart</span>
        ) : badge ? (
          <span className={`market-product-card__badge buyx-card__badge is-${tagTone}`}>{badge}</span>
        ) : null}
        <div className="market-product-card__copy">
          <ProductCardTitle title={product.title} />
          {product.store_name && <p className="buyx-card__store">{product.store_name}</p>}
          <p className="market-product-card__photo-price">
            <span className="market-product-card__amount">
              <span className="market-product-card__currency">{!priceOverride && pricing.from ? "From UGX" : "UGX"}</span>
              {Math.round(price).toLocaleString("en-UG")}
            </span>
            {compareAt != null && <s>{Math.round(compareAt).toLocaleString("en-UG")}</s>}
          </p>
        </div>
      </PushLink>
      <button
        type="button"
        onClick={onTrigger}
        disabled={busy}
        aria-label={plusLabel ?? (done ? `${product.title} added to cart` : `Add ${product.title} to cart`)}
        className={`market-product-card__photo-add${done ? " is-added" : ""}${inCart > 0 && !done ? " has-count" : ""}`}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          : done ? <Check className="h-5 w-5" aria-hidden />
          : inCart > 0 && !addLabel ? <span className="tabular-nums">{inCart}</span>
          : <><Plus aria-hidden />{addLabel && <span>{addLabel}</span>}</>}
      </button>
    </article>
  );
}

/**
 * The one product card used across Buy. Products with owner-defined variations flip on "+" to pick them
 * (ProductFlipCard); everything else adds straight away.
 */
export function BuyProductCard({
  product, size = "compact", tag, tagTone, inCart = 0, addLabel, href, fallbackCategory, settings, onAdd,
}: {
  product: BuyCardProduct;
  size?: "compact" | "featured";
  tag?: string | null;
  tagTone?: "gold" | "dark" | "plain";
  inCart?: number;
  addLabel?: string;
  href?: string;
  fallbackCategory?: string;
  settings?: ProductVariationSettings;
  onAdd: (variant?: MarketVariant) => unknown;
}): ReactNode {
  const [picked, setPicked] = useState<{ price: number; compareAt: number | null } | null>(null);
  return (
    <ProductFlipCard
      product={{ id: product.id, price: product.price, variants: product.variants as never, options: product.options, inventory_quantity: product.inventory_quantity }}
      title={product.title}
      settings={settings}
      featured={size === "featured"}
      onPrice={(next, was) => setPicked(next == null ? null : { price: next, compareAt: was })}
      onAdd={(v) => onAdd(v as MarketVariant | undefined)}
      renderFront={(ctx) => (
        <BuyCardFront
          product={product}
          size={size}
          tag={tag}
          tagTone={tagTone}
          inCart={inCart}
          addLabel={addLabel}
          href={href}
          fallbackCategory={fallbackCategory}
          priceOverride={picked}
          state={{ busy: ctx.busy, done: ctx.done, onTrigger: ctx.onTrigger }}
        />
      )}
    />
  );
}
