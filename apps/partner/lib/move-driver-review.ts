export type DriverMoveRecord = {
  orderId: string;
  role: string;
  move: Record<string, unknown>;
  orderStage: string;
};

const recorded = (value: unknown) => typeof value === "string" && value.trim().length > 0;
const flag = (value: unknown): boolean | null => value === 1 || value === "1" || value === true ? true : value === 0 || value === "0" || value === false ? false : null;

/** Driver UI affordances depend on the current authorized freight record, never a local stage guess. */
export function moveDriverReview({ orderId, role, move, orderStage }: DriverMoveRecord) {
  if (role !== "driver" || move.order_id !== orderId) return null;
  const freightStage = String(move.freight_stage ?? "");
  const senderManifest = recorded(move.manifest_sender_agreed_at);
  const driverManifest = recorded(move.manifest_driver_agreed_at);
  const manifestAgreed = senderManifest && driverManifest && recorded(move.manifest_locked_at);
  const senderLoading = recorded(move.loading_sender_confirmed_at);
  const driverLoading = recorded(move.loading_driver_confirmed_at);
  const loadingConfirmed = senderLoading && driverLoading;
  const recipientUnloading = recorded(move.unloading_recipient_confirmed_at);
  const driverUnloading = recorded(move.unloading_driver_confirmed_at);
  const unloadingConfirmed = recipientUnloading && driverUnloading;
  const custody = flag(move.custody_active);
  const operationsApproved = flag(move.restricted_review_required) === false || move.restricted_review_status === "approved";
  const atCollection = orderStage === "Arrived" && custody === false && recorded(move.driver_arrived_collection_at) && ["driver_at_collection", "manifest_agreed"].includes(freightStage);
  const atDestination = orderStage === "PickedUp" && freightStage === "arrived_destination" && custody === true && loadingConfirmed && recorded(move.arrived_destination_at);
  const released = custody === false && unloadingConfirmed && move.unloading_condition === "good" && ["unloaded_confirmed", "completed"].includes(freightStage);
  const custodyLabel = released ? "Released after both unloading confirmations" : custody === null ? "Custody status unavailable" : custody ? "Recorded in driver custody" : "No active driver custody recorded";
  return {
    freightStage, senderManifest, driverManifest, manifestAgreed, senderLoading, driverLoading, recipientUnloading, driverUnloading, operationsApproved, released, custodyLabel,
    canApproach: orderStage === "Shop" && custody === false && ["assigned", "funded"].includes(freightStage),
    canArriveCollection: ["Deliver", "Arrived"].includes(orderStage) && custody === false && ["assigned", "funded"].includes(freightStage),
    canConfirmManifest: atCollection && !driverManifest,
    canConfirmLoading: atCollection && manifestAgreed && operationsApproved && !driverLoading,
    canDepart: orderStage === "PickedUp" && freightStage === "loaded_in_custody" && custody === true && loadingConfirmed && manifestAgreed && operationsApproved,
    canArriveDestination: orderStage === "PickedUp" && freightStage === "in_transit" && custody === true && loadingConfirmed && recorded(move.departed_at),
    canConfirmUnloading: atDestination && !driverUnloading,
    canRequestSettlement: orderStage === "Handover" && freightStage === "unloaded_confirmed" && released,
  };
}

export function moveDriverLoadingInput(code: string, note: string, senderConfirmed: boolean): { loadingCode?: string; conditionNote?: string } | null {
  const loadingCode = senderConfirmed ? "" : code.trim();
  const conditionNote = note.trim();
  if ((loadingCode && !/^\d{6}$/.test(loadingCode)) || conditionNote.length > 400) return null;
  return { ...(loadingCode ? { loadingCode } : {}), ...(conditionNote ? { conditionNote } : {}) };
}

export type DriverUnloadingCondition = "good" | "partial" | "damaged" | "refused";
export function moveDriverUnloadingInput(condition: string, note: string, code: string, recipientConfirmed: boolean): { condition: DriverUnloadingCondition; unloadingCode?: string; conditionNote?: string } | null {
  if (condition !== "good" && condition !== "partial" && condition !== "damaged" && condition !== "refused") return null;
  const unloadingCode = recipientConfirmed || condition !== "good" ? "" : code.trim();
  const conditionNote = note.trim();
  if ((condition !== "good" && !conditionNote) || conditionNote.length > 500 || (unloadingCode && !/^\d{6}$/.test(unloadingCode))) return null;
  return { condition, ...(unloadingCode ? { unloadingCode } : {}), ...(conditionNote ? { conditionNote } : {}) };
}

/** Only the explicit, assignment-verified legacy response permits the original controls. */
export function isLegacyMoveDriverRead(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const response = error as { status?: unknown; code?: unknown };
  return response.status === 409 && response.code === "legacy_move_booking";
}
