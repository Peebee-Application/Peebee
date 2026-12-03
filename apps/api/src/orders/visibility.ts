/**
 * What each party is allowed to see of an order.
 *
 * Both helpers here exist because `SELECT o.*` is convenient and indiscriminate
 * — it hands every column to whoever asked, and two of those columns shouldn't
 * travel as far as the query does.
 */

type Row = Record<string, unknown>;

export type OrderViewer = { sub: string; role: "customer" | "rider" | "admin" };

/**
 * The handover PIN proves the customer physically received the goods. A rider
 * who can read it can claim a handover that never happened, which is the one
 * thing the PIN exists to prevent — so it only goes to the customer whose
 * order it is (and to admins, who need it for support).
 *
 * Handover is customer-driven today, so this isn't exploitable right now. It
 * becomes exploitable the moment handover moves into the rider's app, and the
 * fix costs nothing today.
 */
export function redactOrder(order: Row | undefined, viewer: OrderViewer): Row | undefined {
  if (!order) return order;
  if (viewer.role === "admin") return order;
  if (viewer.role === "rider") {
    // On a laundry pickup the laundry enters the code, so the assigned rider must be able to read it out.
    if (order.laundry_leg === "pickup" && order.rider_id === viewer.sub) {
      const { share_token: _share, ...rest } = order;
      return rest;
    }
    const { pin_code: _pin, share_token: _share, ...rest } = order;
    return rest;
  }
  if (order.customer_id === viewer.sub) {
    const { restaurant_outlet_code: _outletCode, restaurant_outlet_name: _outletName, ...rest } = order;
    return rest;
  }
  const { pin_code: _pin, share_token: _share, restaurant_outlet_code: _outletCode,
    restaurant_outlet_name: _outletName, ...rest } = order;
  return rest;
}

export function redactOrders(orders: Row[], viewer: OrderViewer): Row[] {
  return orders.map((o) => redactOrder(o, viewer) as Row);
}

/** Coordinates rounded to ~100m. Enough to place a job on a map and judge
 * whether it's worth taking, not enough to identify a front door. */
function coarse(value: unknown): number | null {
  return typeof value === "number" ? Math.round(value * 1000) / 1000 : null;
}

/**
 * An open job is visible to *every* online rider, including all the ones who
 * never take it — so it carries the least that still lets a rider decide.
 * Full name, street address and exact coordinates are withheld until someone
 * actually claims the job and becomes accountable for it.
 */
export function toOpenJob(
  order: Row,
  extras: {
    distanceKm: number | null;
    outOfServiceRange: boolean;
    applied: boolean;
    /** Set when riders may bid on this job: the app price and the allowed range. */
    bidding?: { appPrice: number | null; min: number | null; max: number | null } | null;
    /** Name your fare: the customer's own price, the app's quote, the counter band and this rider's open counter. */
    fareOffer?: {
      amount: number;
      quote: number;
      min: number;
      max: number;
      expiresAt: string | null;
      expired: boolean;
      myCounter: { id: string; amount: number; expiresAt: string | null } | null;
    } | null;
  },
): Row {
  const fullName = (order.customer_name as string | null)?.trim();
  return {
    id: order.id,
    type: order.type,
    stage: order.stage,
    matching_mode: order.matching_mode,
    payment_rail: order.payment_rail,
    currency: order.currency,
    estimated_total: order.estimated_total,
    final_total: order.final_total,
    delivery_fee: order.delivery_fee,
    pickup_area: order.pickup_area,
    destination_area: order.destination_area,
    pickup_lat: coarse(order.pickup_lat),
    pickup_lng: coarse(order.pickup_lng),
    destination_lat: coarse(order.destination_lat),
    destination_lng: coarse(order.destination_lng),
    distance_km: order.distance_km,
    matched_out_of_range: order.matched_out_of_range,
    created_at: order.created_at,
    updated_at: order.updated_at,
    // First name only — enough to label the card ("Sharon's List"), not
    // enough to identify someone from a feed anyone can sign up to watch.
    customer_name: (order.laundry_leg === "pickup" || order.laundry_leg === "delivery") ? null : (fullName ? fullName.split(/\s+/)[0] : null),
    // A food order is `type: 'shopping'` with restaurant_id set (see
    // 0034_order_restaurant.sql) — surfaced here so the rider app can
    // categorize it as "Food" rather than plain "Shopping".
    restaurant_id: order.restaurant_id ?? null,
    restaurant_name: order.restaurant_name ?? null,
    // A marketplace store / grocery order is `type: 'shopping'` with store_id set
    store_id: order.store_id ?? null,
    store_name: order.store_name ?? null,
    store_category: order.store_category ?? null,
    bundle_order_count: Number(order.bundle_order_count ?? 1),
    bundle_pickups: (order.bundle_pickups as string | null | undefined) ?? null,
    is_ride: order.is_ride ?? 0,
    // A laundry bag trip (customer -> laundry, or laundry -> customer). Areas stay; no street address or phone on the open card.
    laundry: order.laundry_leg === "pickup" || order.laundry_leg === "delivery"
      ? {
          leg: order.laundry_leg,
          bags: Number(order.laundry_bag_count ?? 0),
          pickupLabel: order.laundry_leg === "pickup" ? "Customer pickup" : "Laundry pickup",
          dropLabel: order.laundry_leg === "pickup" ? "Drop at laundry" : "Return to customer",
        }
      : null,
    // Multi-stop rides (0104): how many stops between pickup and destination.
    stop_count: Number(order.stop_count ?? 0),
    ...extras,
  };
}
