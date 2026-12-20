import type { FoodNearbyItem, MenuItem, RestaurantMenu } from "@peebee/shared";

/** Coalesce concurrent fetches; transient failures are not cached. Unknown items are not addable. */
export function createNearbyMenuLookup(fetchMenu: (restaurantId: string) => Promise<RestaurantMenu>) {
  const pending = new Map<string, Promise<RestaurantMenu>>();
  return async ({ restaurantId, id }: Pick<FoodNearbyItem, "restaurantId" | "id">): Promise<MenuItem | null> => {
    let request = pending.get(restaurantId);
    if (!request) {
      request = Promise.resolve().then(() => fetchMenu(restaurantId));
      pending.set(restaurantId, request);
      const clear = () => { if (pending.get(restaurantId) === request) pending.delete(restaurantId); };
      void request.then(clear, clear);
    }
    try {
      const menu = await request;
      const dish = [...menu.categories.flatMap((category) => category.items), ...(menu.uncategorizedItems ?? [])]
        .find((item) => item.id === id);
      return dish?.available ? dish : null;
    } catch {
      return null;
    }
  };
}
