"use client";

import { useId, useRef, type ReactNode } from "react";
import { SnapDots, useSnapTrack } from "../buy/motion";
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
  const titleId = useId();
  const track = useRef<HTMLDivElement>(null);
  const { index, moving, go } = useSnapTrack(track, items.length);
  const activeIndex = Math.min(index, items.length - 1);

  if (items.length === 0) return null;

  return (
    <section className="market-product-featured" aria-labelledby={titleId}>
      <h3 id={titleId} className="market-product-featured__title">featured</h3>
      <div className="market-product-featured__window">
        <div
          ref={track}
          className="market-product-featured__track"
          role="list"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            go(activeIndex + (event.key === "ArrowRight" ? 1 : -1));
          }}
        >
          {items.map((item) => (
            <div className="market-product-featured__item" key={itemKey(item)} role="listitem">
              {renderItem(item)}
            </div>
          ))}
        </div>
      </div>
      <SnapDots
        count={items.length}
        index={activeIndex}
        moving={moving}
        labels={items.map((_, position) => `Show featured product ${position + 1}`)}
        onPick={go}
      />
    </section>
  );
}
