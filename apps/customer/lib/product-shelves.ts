export type ProductShelfGroup<T> = { name: string; products: T[] };

/** Pick a small featured set for every category represented in the current product list. */
export function groupProductsForFeature<T>(
  products: T[],
  limit = 4,
  categoryOf: (product: T) => string | null | undefined = (product) => {
    const item = product as T & { category_name?: string | null };
    return item.category_name;
  },
): ProductShelfGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const product of products) {
    const name = categoryOf(product)?.trim() || "Other products";
    const items = groups.get(name) ?? [];
    if (items.length >= limit) continue;
    items.push(product);
    groups.set(name, items);
  }
  return [...groups].map(([name, items]) => ({ name, products: items }));
}

export function removeFeaturedProducts<T>(
  products: T[],
  featured: ProductShelfGroup<T>[],
  idOf: (product: T) => string = (product) => (product as T & { id: string }).id,
): T[] {
  const featuredIds = new Set(featured.flatMap((group) => group.products.map(idOf)));
  return products.filter((product) => !featuredIds.has(idOf(product)));
}
