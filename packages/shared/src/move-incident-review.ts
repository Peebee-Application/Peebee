export const moveIncidentKinds = {
  damaged: "Damaged cargo",
  missing: "Missing cargo",
  partial_delivery: "Partial delivery",
  inaccessible: "Collection or destination inaccessible",
  refused_load: "Loading refused",
  vehicle_failure: "Vehicle failure",
  driver_no_show: "Driver did not arrive",
  off_network_handover: "Off-app handover issue",
  other: "Other freight issue",
} as const;
type MoveIncidentKind = keyof typeof moveIncidentKinds;
export type MoveIncidentInput = { kind: MoveIncidentKind; description: string; affectedItems: string[] };

export function moveIncidentInput(kind: string, description: string, affectedItems: string[]): MoveIncidentInput | null {
  const note = description.trim();
  if (!Object.hasOwn(moveIncidentKinds, kind) || note.length < 5 || note.length > 1000) return null;
  const items = [...new Set(affectedItems.map((s) => s.trim()))];
  if (items.length > 30 || items.some((s) => !s || s.length > 120)) return null;
  return { kind: kind as MoveIncidentKind, description: note, affectedItems: items };
}

const statusLabels: Record<string, string> = {
  open: "Received · awaiting support review",
  under_review: "Support reviewing",
  approved_for_finance: "Recommended for independent Finance review",
  resolved: "Claim decision recorded",
  rejected: "Claim not approved",
};

export function moveIncidentReview({ role, assigned, orderStage, freightStage, custody, claims }: {
  role: string; assigned: boolean; orderStage: string; freightStage: string; custody: unknown; claims: Record<string, unknown>[];
}) {
  const active = ["Shop", "Deliver", "Arrived", "PickedUp"].includes(orderStage)
    && ["assigned", "funded", "driver_at_collection", "manifest_agreed", "loaded_in_custody", "in_transit", "arrived_destination", "exception_hold"].includes(freightStage);
  const held = freightStage === "exception_hold";
  const returned = freightStage === "returned";
  const custodyActive = custody === 1 || custody === "1" || custody === true;
  const custodyKnown = custodyActive || custody === 0 || custody === "0" || custody === false;
  const records = claims.map((claim, index) => {
    const kind = String(claim.kind ?? "");
    const status = String(claim.status ?? "");
    return {
      id: typeof claim.id === "string" ? claim.id : `record-${index + 1}`,
      kind: Object.hasOwn(moveIncidentKinds, kind) ? moveIncidentKinds[kind as MoveIncidentKind] : "Freight issue",
      status: Object.hasOwn(statusLabels, status) ? statusLabels[status] : "Review status unavailable",
      description: typeof claim.description === "string" ? claim.description : "",
      date: typeof claim.created_at === "string" ? claim.created_at.slice(0, 10) : "",
    };
  });
  return {
    canReport: ["customer", "driver"].includes(role) && assigned && active && custodyKnown,
    records,
    recoveryMessage: held
      ? custodyActive
        ? "Cargo remains in recorded custody. Contact Peebee support for coordinated recovery or safe return. A claim decision alone does not release cargo."
        : custodyKnown
          ? "Freight is on exception hold. Contact Peebee support to review next steps. An issue report does not confirm a replacement driver or refund."
          : "Custody status is unavailable. Contact Peebee support before any recovery action."
      : returned
        ? "Return to sender is recorded. Payment or compensation recovery is separate; check your recorded payment history or contact support."
        : null,
  };
}
