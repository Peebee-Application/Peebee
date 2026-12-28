export type FoodSellerStatus =
  | "pending_acceptance"
  | "accepted"
  | "preparing"
  | "ready"
  | "picked_up"
  | "rejected"
  | "cancelled";

/** Seller-facing food queue. Keep customer PINs, payment secrets and GPS out. */
export type FoodSellerOrder = {
  id: string;
  stage: string;
  customerId: string;
  customerName: string;
  riderName: string | null;
  createdAt: string;
  updatedAt: string;
  items: { name: string; quantity: number; unitPrice: number | null }[];
  itemsTotal: number | null;
  sellerStatus?: FoodSellerStatus | null;
  prepMinutes?: number | null;
  pickupCode?: string | null;
  fulfillmentMode?: "delivery" | "collection";
  bagsCount?: number | null;
  sellerConfirmedAt?: string | null;
  riderConfirmedAt?: string | null;
  funded?: boolean;
};
export type FoodSellerOrders = {
  orders: FoodSellerOrder[];
  counts: { active: number; history: number };
  nextCursor: string | null;
};
export const FOOD_ORDER_HISTORY_STAGES = [
  "Handover",
  "Settle",
  "Cancelled",
] as const;
type FoodOrderStatusContext = Pick<FoodSellerOrder, "funded" | "sellerStatus" | "fulfillmentMode">;

export function foodOrderAwaitingConfirmation(stage: string, funded?: boolean): boolean {
  return ["Create", "Match", "Fund"].includes(stage) || (funded === false && ["Shop", "Approve", "Substitute"].includes(stage));
}

export function foodOrderStatus(stage: string, context: FoodOrderStatusContext = {}): string {
  const collection = context.fulfillmentMode === "collection";
  if (stage === "Cancelled") return "Cancelled";
  if (stage === "Settle") return "Completed";
  if (stage === "Handover") return collection ? "Collected · settlement pending" : "Delivered · settlement pending";
  if (stage === "Create" && collection) return "Awaiting confirmation";
  if (stage === "Fund" || stage === "Match" || (context.funded === false && ["Shop", "Approve", "Substitute"].includes(stage))) {
    return "Awaiting payment confirmation";
  }
  if (["Shop", "Approve"].includes(stage) && context.sellerStatus) {
    const status: Record<FoodSellerStatus, string> = {
      pending_acceptance: "Awaiting seller acceptance",
      accepted: "Accepted",
      preparing: "Preparing",
      ready: collection ? "Ready for customer collection" : "Ready for rider pickup",
      picked_up: collection ? "Customer collection confirmed" : "Pickup confirmed",
      rejected: "Declined · review order",
      cancelled: "Cancelled",
    };
    const label = status[context.sellerStatus];
    if (label) return label;
  }
  const labels: Record<string, string> = {
    Create: "Awaiting a rider",
    Match: "Awaiting payment confirmation",
    Shop: "Confirmed · for pickup",
    Substitute: "Item change requested",
    Approve: "Changes approved · for pickup",
    Deliver: "Out for delivery",
    Arrived: "At the customer's location",
    Handover: "Delivered · settlement pending",
    Settle: "Completed",
    Cancelled: "Cancelled",
  };
  return labels[stage] ?? "In progress";
}
