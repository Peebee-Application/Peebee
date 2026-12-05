import type { ReactNode } from "react";

export function FeaturedProductSlider<T>({
  title,
  items,
  itemKey,
  renderItem,
}: {
  title: string;
  items: T[];
  itemKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
}) {
  return (
    <section className="market-product-featured" aria-label={`Featured ${title}`}>
      <h3 className="market-product-featured__title">{title}</h3>
      <div className="market-product-featured__track" role="list" aria-label={`Featured ${title}`}>
        {items.map((item) => (
          <div className="market-product-featured__item" key={itemKey(item)} role="listitem">
            {renderItem(item)}
          </div>
        ))}
      </div>
    </section>
  );
}
