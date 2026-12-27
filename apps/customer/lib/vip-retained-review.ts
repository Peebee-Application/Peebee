import type { ChauffeurHire } from "@peebee/shared";

export function vipRecordedServiceTime(value: string | null | undefined): string | null {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return new Intl.DateTimeFormat("en-UG", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala",
  }).format(new Date(value)) + " EAT";
}

/** Read only the returned contract state; elapsed clock time is not fulfillment. */
export function vipRetainedStatus(hire: ChauffeurHire): string {
  if (hire.driverConfirmedAt) return "Service completion recorded. Please review and confirm your service.";
  const end = vipRecordedServiceTime(hire.endsAt);
  const pause = vipRecordedServiceTime(hire.pausedUntil);
  if (pause) return `Agreed break until ${pause}`;
  if (!end) return "Service end time not available.";
  if (hire.remainingSeconds <= 0) return `Recorded service window ended ${end}. Awaiting completion confirmation.`;
  return `Recorded end ${end} · ${Math.ceil(hire.remainingSeconds / 60)} min remaining`;
}

/** A proposed time is not the currently agreed service end, and a review is not approval. */
export function vipRetainedAdjustmentReview(hire: ChauffeurHire): {
  currentEnd: string | null; proposedEnd: string | null; note: string;
} | null {
  const adjustment = hire.adjustment;
  if (!adjustment) return null;
  const pending = adjustment.status === "proposed";
  return {
    currentEnd: vipRecordedServiceTime(hire.endsAt),
    proposedEnd: adjustment.kind === "dispute" ? null : vipRecordedServiceTime(adjustment.proposed_end_at),
    note: adjustment.kind === "early_end"
      ? pending ? "The recorded service window remains unchanged until the early end is reviewed." : "Awaiting Peebee Finance review. The early end and any refund are not confirmed."
      : adjustment.kind === "dispute"
        ? "Awaiting Peebee review. A reported issue is not a completed resolution."
        : pending ? "This is a requested change, not the current service window. Review before deciding." : "Awaiting Peebee review. The proposed change is not confirmed.",
  };
}
