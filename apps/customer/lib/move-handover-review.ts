export type MoveCustomerHandoverInput = {
  orderId: string;
  role: string;
  move: Record<string, unknown>;
  orderStage: string;
  assigned: boolean;
  paymentConfirmed: boolean;
};

const recorded = (value: unknown) => typeof value === "string" && value.trim().length > 0;

/** These are customer UI affordances for the returned freight record, not server authorization. */
export function moveCustomerHandoverReview(input: MoveCustomerHandoverInput) {
  const { role, move, orderStage, orderId, assigned, paymentConfirmed } = input;
  if (role !== "customer" || move.order_id !== orderId) return null;
  const freightStage = String(move.freight_stage ?? "");
  const senderManifest = recorded(move.manifest_sender_agreed_at);
  const driverManifest = recorded(move.manifest_driver_agreed_at);
  const manifestLocked = recorded(move.manifest_locked_at);
  const senderLoading = recorded(move.loading_sender_confirmed_at);
  const driverLoading = recorded(move.loading_driver_confirmed_at);
  const recipientUnloading = recorded(move.unloading_recipient_confirmed_at);
  const driverUnloading = recorded(move.unloading_driver_confirmed_at);
  const custody = move.custody_active === 1 || move.custody_active === "1" || move.custody_active === true;
  const custodyKnown = custody || move.custody_active === 0 || move.custody_active === "0" || move.custody_active === false;
  const operationsApproved = (move.restricted_review_required === 0 || move.restricted_review_required === "0" || move.restricted_review_required === false) || move.restricted_review_status === "approved";
  const active = assigned && paymentConfirmed && custodyKnown && !["Cancelled", "Handover", "Settle"].includes(orderStage);
  const atCollection = active && orderStage === "Arrived" && recorded(move.driver_arrived_collection_at) && ["driver_at_collection", "manifest_agreed"].includes(freightStage) && !custody;
  const manifestAgreed = senderManifest && driverManifest && manifestLocked;
  const loadingConfirmed = senderLoading && driverLoading;
  const atDestination = active && orderStage === "PickedUp" && freightStage === "arrived_destination" && recorded(move.arrived_destination_at) && custody && loadingConfirmed;
  const unloadingConfirmed = recipientUnloading && driverUnloading;
  const released = custodyKnown && !custody && unloadingConfirmed && ["unloaded_confirmed", "completed"].includes(freightStage);
  const custodyLabel = released ? "Released after both unloading confirmations" : !custodyKnown ? "Custody status unavailable" : custody ? "Recorded in driver custody" : "No active driver custody recorded";
  return {
    freightStage, senderManifest, driverManifest, manifestAgreed, senderLoading, driverLoading, recipientUnloading, driverUnloading, custodyLabel, operationsApproved, released,
    canConfirmManifest: atCollection && !senderManifest,
    canConfirmLoading: atCollection && manifestAgreed && operationsApproved && !senderLoading,
    canConfirmUnloading: atDestination && !recipientUnloading,
  };
}

export type MoveUnloadingCondition = "good" | "partial" | "damaged" | "refused";

export function moveUnloadingReview(condition: string, note: string): { condition: MoveUnloadingCondition; conditionNote?: string } | null {
  if (condition !== "good" && condition !== "partial" && condition !== "damaged" && condition !== "refused") return null;
  const conditionNote = note.trim();
  if (condition !== "good" && !conditionNote) return null;
  if (conditionNote.length > 500) return null;
  return { condition, ...(conditionNote ? { conditionNote } : {}) };
}
