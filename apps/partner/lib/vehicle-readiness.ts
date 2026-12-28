export type PhotoPolicy = { max: number; minRequired: number };

export function vehiclePhotoPolicy(value: PhotoPolicy | null | undefined): PhotoPolicy | null {
  if (!value || !Number.isSafeInteger(value.max) || !Number.isSafeInteger(value.minRequired)
      || value.max < 0 || value.minRequired < 0 || value.minRequired > value.max) return null;
  return value;
}

export function vehicleReviewSummary(status: string, photoCount: number, policy: PhotoPolicy | null) {
  const missing = policy == null ? null : Math.max(0, policy.minRequired - photoCount);
  const review = status === "approved" ? "Vehicle approved"
    : status === "pending" ? "Pending vehicle review"
    : status === "rejected" ? "Vehicle not approved"
    : status === "suspended" ? "Vehicle paused" : "Review status unavailable";
  const photos = missing == null ? "Current photo requirements unavailable"
    : missing > 0 ? `${missing} more photo${missing === 1 ? "" : "s"} needed under current settings`
    : "Configured photo count met; photo count alone is not approval";
  return { review, photos, missing };
}

/** The plate is entered by the owner; model references must never supply it. */
export function enteredRegistrationPlate(value: string): string | null {
  const plate = value.trim().toUpperCase();
  return plate.length >= 3 && plate.length <= 16 ? plate : null;
}
