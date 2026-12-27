import type { CarConfig, CarMe, CarPartnerStatus } from "@peebee/shared";

export type CarRole = "owner" | "driver";
export type CarDocumentKind = "national_id" | "licence";

export const CAR_DOCUMENT_LABELS: Record<CarDocumentKind, string> = { national_id: "National ID", licence: "Driving licence" };

/** A missing policy or unavailable file status is not evidence of completed verification. */
export function documentProgress(
  role: CarRole,
  policy: CarConfig["kyc"] | null | undefined,
  documents: CarMe["documents"] | null | undefined,
): { required: CarDocumentKind[]; onFile: CarDocumentKind[]; missing: CarDocumentKind[] } | null {
  if (!policy || typeof policy.ownerIdRequired !== "boolean" || typeof policy.driverIdRequired !== "boolean" || typeof policy.driverLicenceRequired !== "boolean") return null;
  const required: CarDocumentKind[] = role === "owner"
    ? (policy.ownerIdRequired ? ["national_id"] : [])
    : [...(policy.driverIdRequired ? ["national_id" as const] : []), ...(policy.driverLicenceRequired ? ["licence" as const] : [])];
  if (required.some((kind) => typeof documents?.[kind] !== "boolean")) return null;
  return { required, onFile: required.filter((kind) => documents?.[kind] === true), missing: required.filter((kind) => documents?.[kind] === false) };
}

/** Document presence is different from a decision on the role or individual document. */
export function documentStatusMessage(roleStatus: CarPartnerStatus, progress: NonNullable<ReturnType<typeof documentProgress>>): string {
  if (roleStatus === "none" && progress.required.length === 0) return "Current settings list no required identity uploads for this role. Applying still requires an approval decision.";
  if (roleStatus === "none") return "Prepare any missing documents. You can upload them here after submitting your application.";
  if (roleStatus === "suspended") return "Your role is paused. Uploading a document does not restore approval; contact support.";
  if (roleStatus === "rejected") return "Your role was not approved. Check the current requirements before applying again.";
  if (roleStatus === "approved") return "Your role has been approved. Check the current configured document requirements below.";
  if (progress.required.length === 0) return "Current settings list no required identity uploads for this role. Your application is still waiting for a decision.";
  if (progress.missing.length === 0) return "All currently required uploads are on file. Your role remains pending until Peebee reviews it.";
  return "Your application is recorded. Upload the remaining required documents; approval is still pending.";
}

/** Validate a supplied calendar date, without adding an approval or expiry policy. */
export function validOptionalLicenceDate(value: string): boolean {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
