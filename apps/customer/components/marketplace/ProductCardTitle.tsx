import type { CSSProperties } from "react";

export function ProductCardTitle({ title, as: Tag = "h3" }: { title: string; as?: "h3" | "p" }) {
  const length = Array.from(title.trim().replace(/\s+/g, " ")).length;
  const style = { "--product-title-length": Math.max(1, length) } as CSSProperties;

  return <Tag className="market-product-card__photo-title" style={style}>{title}</Tag>;
}
