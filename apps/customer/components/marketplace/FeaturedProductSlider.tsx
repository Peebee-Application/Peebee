import type { ReactNode } from "react";
import "../../app/shopping-collection.css";

export function FeaturedProductSlider<T>({
  items,
  itemKey,
  renderItem,
}: {
  items: T[];
  itemKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
}) {
  return (
    <section className="market-product-featured" aria-label="Featured products">
      <h3 className="market-product-featured__title">Featured products</h3>
      <div className="market-product-featured__track" role="list" tabIndex={0}>
        {items.map((item) => (
          <div className="market-product-featured__item" key={itemKey(item)} role="listitem">
            {renderItem(item)}
          </div>
        ))}
      </div>
    </section>
  );
}
