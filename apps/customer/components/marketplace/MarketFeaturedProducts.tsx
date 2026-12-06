import { FeaturedProductSlider } from "./FeaturedProductSlider";
import { MarketProductCard, type MarketProduct } from "./MarketplaceUI";
import type { MarketVariant } from "../../lib/product-pricing";

export function MarketFeaturedProducts<T extends MarketProduct>({
  products, fallbackCategory, onAdd,
}: {
  products: T[];
  fallbackCategory?: string;
  onAdd: (product: T, variant?: MarketVariant) => void;
}) {
  return (
    <FeaturedProductSlider
      items={products.slice(0, 4)}
      itemKey={(product) => product.id}
      renderItem={(product) => (
        <MarketProductCard
          product={product}
          fallbackCategory={fallbackCategory}
          photoStyle
          size="featured"
          onAdd={(variant) => onAdd(product, variant)}
        />
      )}
    />
  );
}
