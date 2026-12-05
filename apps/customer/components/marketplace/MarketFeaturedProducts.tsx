import { FeaturedProductSlider } from "./FeaturedProductSlider";
import { MarketProductCard, type MarketProduct } from "./MarketplaceUI";

export function MarketFeaturedProducts<T extends MarketProduct>({
  products, fallbackCategory, onAdd,
}: {
  products: T[];
  fallbackCategory?: string;
  onAdd: (product: T) => void;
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
          onAdd={() => onAdd(product)}
        />
      )}
    />
  );
}
