import type { StructuredUgandaAddress } from "./uganda-areas.js";

export type PetitionEnvironment = "practice" | "live";

export type PetitionStatus =
  | "draft"
  | "collecting"
  | "target_reached"
  | "closed"
  | "ready"
  | "submitted"
  | "acknowledged"
  | "response_received"
  | "resolved"
  | "partly_resolved"
  | "declined"
  | "not_submitted"
  | "redirected";

export const PETITION_STATUS_LABELS: Record<PetitionStatus, string> = {
  draft: "Draft",
  collecting: "Collecting signatures",
  target_reached: "Target reached, not submitted",
  closed: "Closed for signing",
  ready: "Ready for submission",
  submitted: "Submitted to authority",
  acknowledged: "Acknowledged by authority",
  response_received: "Response received",
  resolved: "Resolved",
  partly_resolved: "Partly resolved",
  declined: "Declined by authority",
  not_submitted: "Not submitted",
  redirected: "Redirected to another office",
};

export const PETITION_CATEGORIES = [
  "Safety & Streetlights",
  "Roads & Transport",
  "Water & Sanitation",
  "Health Services",
  "Education & Schools",
  "Environment & Waste",
  "Markets & Livelihoods",
  "Local Governance",
] as const;

export type PetitionCategory = (typeof PETITION_CATEGORIES)[number];

export type AuthorityConfirmationStatus = "verified" | "unconfirmed" | "unresolved";

export type EligibilityMode = "open" | "area_restricted";

export type PhoneVerificationStatus = "unconfirmed" | "phone_confirmed" | "assisted_review";
export type IdentityVerificationStatus = "self_declared" | "independently_verified";
export type ResidencyVerificationStatus =
  | "self_declared"
  | "independently_verified"
  | "review_pending"
  | "ineligible_area";

export type SignatureState =
  | "eligible"
  | "pending_review"
  | "ineligible"
  | "withdrawn"
  | "superseded_reconsent_required";

export type BackupOrganizerStatus = "none" | "invited" | "accepted" | "declined";

export type SubmissionChannel =
  | "in_person"
  | "official_portal"
  | "registered_mail"
  | "email_and_physical"
  | "practice_simulation";

export type AcknowledgmentProofType = "stamped_copy" | "case_reference" | "official_reply";

export type PetitionOutcomeStatus = "resolved" | "partly_resolved" | "declined";

export type PetitionRequiredField =
  | "legal_name"
  | "district"
  | "municipality"
  | "ward"
  | "village"
  | "landmark"
  | "phone";

export type SignerRelationship =
  | "resident"
  | "commuter"
  | "business_operator"
  | "other_stakeholder";

export const SIGNER_RELATIONSHIP_LABELS: Record<SignerRelationship, string> = {
  resident: "Resident",
  commuter: "Daily commuter / road user",
  business_operator: "Local business / market operator",
  other_stakeholder: "Other affected person",
};

export interface AuthorityDirectoryEntry {
  id: string;
  name: string;
  office: string;
  areaCode: string;
  areaLabel: string;
  level: "municipal" | "district" | "ministry" | "parliament" | "agency";
  confirmationStatus: AuthorityConfirmationStatus;
  acceptedFormatProfileId: string;
  notes: string;
  environment: PetitionEnvironment;
  approvedContactChannel?: string;
  requiredFields?: PetitionRequiredField[];
  confirmationEvidence?: string;
  reviewedAt?: string | null;
  categoryTags?: string[];
}

export interface LegalFormatProfile {
  id: string;
  name: string;
  referenceUrl: string;
  confirmationStatus: "confirmed" | "unconfirmed";
  requiresRequestedActionOnSheets: boolean;
  requiresAddressPerSigner: boolean;
  acceptsDigitalAssent: boolean;
  disclaimer: string;
}

export interface ClarionPetitionsConfig {
  /** Practice pilot enabled (isolated synthetic data only). */
  practiceEnabled: boolean;
  /** Live production petitions master switch (defaults OFF until authority & privacy sign-off). */
  liveEnabled: boolean;
  /** Allow creating live petitions when liveEnabled is true. */
  liveCreationEnabled: boolean;
  /** Allow collecting live signatures when liveEnabled is true. */
  liveSigningEnabled: boolean;
  /** Allowed eligibility modes organizers may select. */
  allowedEligibilityModes: EligibilityMode[];
  /** Allowed required fields organizers may select (strictly privacy-minimized). */
  allowedRequiredFields: PetitionRequiredField[];
  /** Max supporting evidence items per petition. */
  maxEvidenceFiles: number;
  /** Max signing attempts per hour per phone/IP. */
  rateLimitSignPerHour: number;
  /** Max OTP requests per hour per phone/IP. */
  rateLimitOtpPerHour: number;
  /** Hours after planned submission date before backup reminder fires and status flags missed handover. */
  backupReminderGraceHours: number;
  /** Short-lived download token TTL in minutes for restricted signer register PDFs. */
  registerExportTtlMinutes: number;
  /** Retention period in days for signer register data after closure. */
  retentionDays: number;
  /** Whether assisted verification is offered for shared phones / inaccessible OTPs. */
  assistedVerificationEnabled: boolean;
  /** Whether guest (no-install) signing is permitted. */
  guestSigningEnabled: boolean;
  /** Configured receiving authorities directory. */
  authoritiesDirectory: AuthorityDirectoryEntry[];
  /** Configured legal submission format profiles. */
  legalFormatProfiles: LegalFormatProfile[];
  /** Admin-controlled server-enforced emergency stop suspending publications, signing, restricted exports/downloads and handovers. */
  emergencyStopActive: boolean;
  /** Recorded reason for active emergency stop. */
  emergencyStopReason: string | null;
  /** Timestamp when emergency stop was activated. */
  emergencyStopActivatedAt: string | null;
  /** Admin user ID who activated emergency stop (independent approver required to reactivate). */
  emergencyStopActivatedBy: string | null;
  /** Monotonic epoch incremented on emergency stop or token revocation to invalidate all outstanding restricted download tokens. */
  restrictedTokenEpoch: number;
}

export const UGANDA_PARLIAMENT_RULE_31_URL =
  "https://www.parliament.go.ug/sites/default/files/RULES_OF_PROCEDURE_MAY_2025.pdf#page=193";

export const DEFAULT_CLARION_PETITIONS_CONFIG: ClarionPetitionsConfig = {
  practiceEnabled: true,
  liveEnabled: false,
  liveCreationEnabled: false,
  liveSigningEnabled: false,
  allowedEligibilityModes: ["open", "area_restricted"],
  allowedRequiredFields: ["legal_name", "district", "municipality", "ward", "village", "landmark", "phone"],
  maxEvidenceFiles: 6,
  rateLimitSignPerHour: 20,
  rateLimitOtpPerHour: 10,
  backupReminderGraceHours: 24,
  registerExportTtlMinutes: 15,
  retentionDays: 180,
  assistedVerificationEnabled: true,
  guestSigningEnabled: true,
  authoritiesDirectory: [
    {
      id: "auth-entebbe-works-practice",
      name: "Entebbe Municipal Council (Example Practice Authority)",
      office: "Office of the Town Clerk / Works & Infrastructure Committee",
      areaCode: "UG-WKS-ENT",
      areaLabel: "Entebbe Municipality, Wakiso",
      level: "municipal",
      confirmationStatus: "verified",
      acceptedFormatProfileId: "ug-local-council-unconfirmed",
      notes: "Fictional/example Practice target for Nakiwogo streetlights pilot. Do not send real communications.",
      environment: "practice",
      approvedContactChannel: "Practice simulated in-person desk (fictional)",
      requiredFields: ["legal_name", "district", "municipality", "ward", "village", "phone"],
      confirmationEvidence: "Synthetic Practice pilot fixture",
      reviewedAt: "2026-12-01",
      categoryTags: ["Safety & Streetlights", "Roads & Transport", "Environment & Waste"],
    },
    {
      id: "auth-entebbe-education-practice",
      name: "Entebbe Municipal Council (Example Practice Authority)",
      office: "Education & Community Services Office",
      areaCode: "UG-WKS-ENT",
      areaLabel: "Entebbe Municipality, Wakiso",
      level: "municipal",
      confirmationStatus: "verified",
      acceptedFormatProfileId: "ug-local-council-unconfirmed",
      notes: "Example Practice target for municipal library/school petitions. Synthetic only.",
      environment: "practice",
      approvedContactChannel: "Practice simulated municipal registry (fictional)",
      requiredFields: ["legal_name", "district", "municipality", "ward", "phone"],
      confirmationEvidence: "Synthetic Practice pilot fixture",
      reviewedAt: "2026-12-01",
      categoryTags: ["Education & Schools", "Local Governance"],
    },
    {
      id: "auth-wakiso-water-practice",
      name: "Wakiso District Local Government (Example Practice Authority)",
      office: "District Water & Health Services Directorate",
      areaCode: "UG-WKS",
      areaLabel: "Wakiso District",
      level: "district",
      confirmationStatus: "unconfirmed",
      acceptedFormatProfileId: "ug-local-council-unconfirmed",
      notes: "Example unconfirmed Practice authority to test unconfirmed-authority handling.",
      environment: "practice",
      approvedContactChannel: "Unconfirmed — requires staff verification",
      requiredFields: ["legal_name", "district", "ward", "village", "phone"],
      categoryTags: ["Water & Sanitation", "Health Services"],
    },
    {
      id: "auth-kcca-roads-practice",
      name: "Kampala Capital City Authority (Example Practice Authority)",
      office: "Directorate of Engineering & Technical Services",
      areaCode: "UG-KLA",
      areaLabel: "Kampala",
      level: "municipal",
      confirmationStatus: "verified",
      acceptedFormatProfileId: "ug-local-council-unconfirmed",
      notes: "Example Practice authority for Kampala transport & markets petitions. Synthetic only.",
      environment: "practice",
      approvedContactChannel: "Practice simulated city hall registry (fictional)",
      requiredFields: ["legal_name", "district", "municipality", "ward", "landmark", "phone"],
      confirmationEvidence: "Synthetic Practice pilot fixture",
      reviewedAt: "2026-12-01",
      categoryTags: ["Roads & Transport", "Markets & Livelihoods", "Safety & Streetlights"],
    },
    {
      id: "auth-ug-parliament-unconfirmed",
      name: "Parliament of Uganda",
      office: "Office of the Clerk to Parliament",
      areaCode: "",
      areaLabel: "National (Uganda)",
      level: "parliament",
      confirmationStatus: "unconfirmed",
      acceptedFormatProfileId: "ug-parliament-rule31-unconfirmed",
      notes: "Subject to 2025 Rules of Procedure, Rule 31 & Appendix F. Electronic assent is NOT confirmed as an accepted parliamentary signature.",
      environment: "live",
      approvedContactChannel: "Unconfirmed — physical Rule 31 filing only until Clerk confirms",
      requiredFields: ["legal_name", "district", "municipality", "ward", "village", "phone"],
    },
  ],
  legalFormatProfiles: [
    {
      id: "ug-local-council-unconfirmed",
      name: "Uganda Local Council / Municipal Petition (Unconfirmed)",
      referenceUrl: UGANDA_PARLIAMENT_RULE_31_URL,
      confirmationStatus: "unconfirmed",
      requiresRequestedActionOnSheets: true,
      requiresAddressPerSigner: true,
      acceptsDigitalAssent: false,
      disclaimer:
        "Format unconfirmed: electronic assent recorded in Clarion is NOT yet formally confirmed as an accepted government signature by the receiving authority.",
    },
    {
      id: "ug-parliament-rule31-unconfirmed",
      name: "Uganda Parliament — 2025 Rules of Procedure, Rule 31 & Appendix F (Unconfirmed)",
      referenceUrl: UGANDA_PARLIAMENT_RULE_31_URL,
      confirmationStatus: "unconfirmed",
      requiresRequestedActionOnSheets: true,
      requiresAddressPerSigner: true,
      acceptsDigitalAssent: false,
      disclaimer:
        "Uganda Parliament's 2025 Rules of Procedure (Rule 31 & Appendix F) prescribe signatures or marks and each signer's address. A Clarion click-and-consent is NOT established as a formally accepted parliamentary signature until confirmed by the Clerk to Parliament.",
    },
  ],
  emergencyStopActive: false,
  emergencyStopReason: null,
  emergencyStopActivatedAt: null,
  emergencyStopActivatedBy: null,
  restrictedTokenEpoch: 1,
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function sanitizeClarionPetitionsConfig(raw: unknown): ClarionPetitionsConfig {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_CLARION_PETITIONS_CONFIG;

  const allowedModesRaw = Array.isArray(input.allowedEligibilityModes)
    ? input.allowedEligibilityModes.filter((m): m is EligibilityMode => m === "open" || m === "area_restricted")
    : d.allowedEligibilityModes;

  const validFields = new Set<PetitionRequiredField>([
    "legal_name",
    "district",
    "municipality",
    "ward",
    "village",
    "landmark",
    "phone",
  ]);
  const allowedFieldsRaw = Array.isArray(input.allowedRequiredFields)
    ? input.allowedRequiredFields.filter((f): f is PetitionRequiredField => validFields.has(f as PetitionRequiredField))
    : d.allowedRequiredFields;

  const authoritiesDirectory = Array.isArray(input.authoritiesDirectory)
    ? input.authoritiesDirectory
        .filter((item): item is AuthorityDirectoryEntry => Boolean(item && typeof item === "object" && typeof (item as AuthorityDirectoryEntry).id === "string" && typeof (item as AuthorityDirectoryEntry).name === "string"))
        .map((item) => ({
          id: String(item.id).trim().slice(0, 64),
          name: String(item.name).trim().slice(0, 140),
          office: String(item.office ?? "").trim().slice(0, 140),
          areaCode: String(item.areaCode ?? "").trim().slice(0, 32),
          areaLabel: String(item.areaLabel ?? "").trim().slice(0, 120),
          level: (["municipal", "district", "ministry", "parliament", "agency"].includes(item.level)
            ? item.level
            : "municipal") as AuthorityDirectoryEntry["level"],
          confirmationStatus: (["verified", "unconfirmed", "unresolved"].includes(item.confirmationStatus)
            ? item.confirmationStatus
            : "unconfirmed") as AuthorityConfirmationStatus,
          acceptedFormatProfileId: String(item.acceptedFormatProfileId ?? "ug-local-council-unconfirmed").trim().slice(0, 64),
          notes: String(item.notes ?? "").trim().slice(0, 500),
          environment: (item.environment === "live" ? "live" : "practice") as PetitionEnvironment,
          approvedContactChannel: typeof item.approvedContactChannel === "string" ? item.approvedContactChannel.trim().slice(0, 200) : undefined,
          requiredFields: Array.isArray(item.requiredFields)
            ? item.requiredFields.filter((f): f is PetitionRequiredField => validFields.has(f as PetitionRequiredField))
            : undefined,
          confirmationEvidence: typeof item.confirmationEvidence === "string" ? item.confirmationEvidence.trim().slice(0, 300) : undefined,
          reviewedAt: typeof item.reviewedAt === "string" && item.reviewedAt.trim() ? item.reviewedAt.trim().slice(0, 40) : null,
          categoryTags: Array.isArray(item.categoryTags)
            ? item.categoryTags.filter((t): t is string => typeof t === "string").map((t) => t.trim().slice(0, 60)).slice(0, 10)
            : undefined,
        }))
    : d.authoritiesDirectory;

  const legalFormatProfiles = Array.isArray(input.legalFormatProfiles)
    ? input.legalFormatProfiles
        .filter((item): item is LegalFormatProfile => Boolean(item && typeof item === "object" && typeof (item as LegalFormatProfile).id === "string" && typeof (item as LegalFormatProfile).name === "string"))
        .map((item) => ({
          id: String(item.id).trim().slice(0, 64),
          name: String(item.name).trim().slice(0, 160),
          referenceUrl: String(item.referenceUrl ?? UGANDA_PARLIAMENT_RULE_31_URL).trim().slice(0, 300),
          confirmationStatus: (item.confirmationStatus === "confirmed" ? "confirmed" : "unconfirmed") as "confirmed" | "unconfirmed",
          requiresRequestedActionOnSheets: item.requiresRequestedActionOnSheets !== false,
          requiresAddressPerSigner: item.requiresAddressPerSigner !== false,
          acceptsDigitalAssent: Boolean(item.acceptsDigitalAssent),
          disclaimer: String(item.disclaimer ?? "").trim().slice(0, 500),
        }))
    : d.legalFormatProfiles;

  return {
    practiceEnabled: input.practiceEnabled !== false,
    liveEnabled: Boolean(input.liveEnabled),
    liveCreationEnabled: Boolean(input.liveCreationEnabled),
    liveSigningEnabled: Boolean(input.liveSigningEnabled),
    allowedEligibilityModes: allowedModesRaw.length > 0 ? [...new Set(allowedModesRaw)] : d.allowedEligibilityModes,
    allowedRequiredFields: allowedFieldsRaw.length > 0 ? [...new Set(allowedFieldsRaw)] : d.allowedRequiredFields,
    maxEvidenceFiles: clampInt(input.maxEvidenceFiles, d.maxEvidenceFiles, 1, 15),
    rateLimitSignPerHour: clampInt(input.rateLimitSignPerHour, d.rateLimitSignPerHour, 3, 200),
    rateLimitOtpPerHour: clampInt(input.rateLimitOtpPerHour, d.rateLimitOtpPerHour, 2, 100),
    backupReminderGraceHours: clampInt(input.backupReminderGraceHours, d.backupReminderGraceHours, 1, 168),
    registerExportTtlMinutes: clampInt(input.registerExportTtlMinutes, d.registerExportTtlMinutes, 2, 60),
    retentionDays: clampInt(input.retentionDays, d.retentionDays, 30, 1825),
    assistedVerificationEnabled: input.assistedVerificationEnabled !== false,
    guestSigningEnabled: input.guestSigningEnabled !== false,
    authoritiesDirectory,
    legalFormatProfiles,
    emergencyStopActive: Boolean(input.emergencyStopActive),
    emergencyStopReason: typeof input.emergencyStopReason === "string" && input.emergencyStopReason.trim() ? input.emergencyStopReason.trim().slice(0, 400) : null,
    emergencyStopActivatedAt: typeof input.emergencyStopActivatedAt === "string" && input.emergencyStopActivatedAt.trim() ? input.emergencyStopActivatedAt.trim().slice(0, 64) : null,
    emergencyStopActivatedBy: typeof input.emergencyStopActivatedBy === "string" && input.emergencyStopActivatedBy.trim() ? input.emergencyStopActivatedBy.trim().slice(0, 80) : null,
    restrictedTokenEpoch: clampInt(input.restrictedTokenEpoch, d.restrictedTokenEpoch, 1, 1000000),
  };
}

export interface PetitionCounts {
  eligible: number;
  pendingReview: number;
  ineligible: number;
  withdrawn: number;
  reconsentRequired: number;
  phoneConfirmed: number;
  assistedReview: number;
  residencySelfDeclared: number;
  residencyIndependentlyVerified: number;
  identityIndependentlyVerified: number;
}

export interface PetitionVersionView {
  id: string;
  petitionId: string;
  versionNumber: number;
  title: string;
  summary: string;
  requestedAction: string;
  authorityName: string | null;
  authorityOffice: string | null;
  authorityStatus: AuthorityConfirmationStatus;
  eligibilityAreaCode: string | null;
  eligibilityAreaLabel: string | null;
  requiredFields: PetitionRequiredField[];
  dataDisclosureNotice: string;
  contentHash: string;
  changeReason: string | null;
  requiresReconsent: boolean;
  createdAt: string;
}

export interface PetitionEvidenceView {
  id: string;
  petitionId: string;
  title: string;
  description: string | null;
  kind: "photo" | "document";
  publicUrl: string | null;
  privacyReviewed: boolean;
  moderationStatus: "pending" | "approved" | "rejected" | "redacted";
  moderationNote: string | null;
  createdAt: string;
}

export interface PetitionTimelineEventView {
  id: string;
  petitionId: string;
  eventType: string;
  visibility: "public" | "organizer" | "admin";
  title: string;
  body: string;
  actorRole: string;
  createdAt: string;
}

export interface PetitionSubmissionView {
  id: string;
  petitionId: string;
  packageId: string;
  versionId: string;
  recipientAuthorityName: string;
  recipientOffice: string | null;
  channel: SubmissionChannel;
  submittedAt: string;
  provenanceNote: string | null;
  acknowledgmentStatus: "awaiting" | "acknowledged" | "redirected";
  acknowledgmentProofType: AcknowledgmentProofType | null;
  acknowledgmentReference: string | null;
  acknowledgmentNote: string | null;
  acknowledgedAt: string | null;
  redirectedToAuthority: string | null;
  redirectedToOffice: string | null;
  redirectionRequiresReconsent: boolean;
  redirectionReconsentCompleted: boolean;
  responseSummary: string | null;
  outcomeStatus: PetitionOutcomeStatus | null;
  followUpAt: string | null;
}

export interface PublicPetitionView {
  id: string;
  slug: string;
  environment: PetitionEnvironment;
  status: PetitionStatus;
  statusLabel: string;
  category: string;
  title: string;
  summary: string;
  requestedAction: string;
  authorityId: string | null;
  authorityName: string | null;
  authorityOffice: string | null;
  authorityStatus: AuthorityConfirmationStatus;
  affectedAreaCode: string | null;
  affectedAreaLabel: string;
  eligibilityMode: EligibilityMode;
  eligibilityAreaCode: string | null;
  eligibilityAreaLabel: string | null;
  eligibilityDescription: string;
  requiredFields: PetitionRequiredField[];
  legalFormatProfile: LegalFormatProfile;
  targetSignatures: number | null;
  deadlineAt: string | null;
  plannedSubmissionAt: string | null;
  missedHandover: boolean;
  organizerDisplayName: string;
  backupOrganizerName: string | null;
  backupOrganizerStatus: BackupOrganizerStatus;
  currentVersionNumber: number;
  currentVersionId: string;
  currentVersionHash: string;
  dataDisclosureNotice: string;
  coverUrl: string;
  outcomeSummary: string | null;
  followUpAt: string | null;
  counts: PetitionCounts;
  evidence: PetitionEvidenceView[];
  timeline: PetitionTimelineEventView[];
  submissions: PetitionSubmissionView[];
  versions: PetitionVersionView[];
  createdAt: string;
  updatedAt: string;
  /** Only true for the authenticated organizer/approved backup/admin inspecting management actions. */
  viewerCanManage?: boolean;
  viewerIsBackup?: boolean;
  viewerHasRegisterAccess?: boolean;
}

export interface SignerReceiptView {
  signatureId: string;
  signerRef: string;
  receiptCode?: string;
  petitionId: string;
  petitionSlug: string;
  petitionTitle: string;
  environment: PetitionEnvironment;
  versionNumber: number;
  versionHash: string;
  requestedActionSnapshot: string;
  recipientSnapshot: string;
  dataDisclosureScope: string[];
  legalName: string;
  address: StructuredUgandaAddress;
  formattedAddress: string;
  phoneMasked: string;
  phoneStatus: PhoneVerificationStatus;
  identityStatus: IdentityVerificationStatus;
  residencyStatus: ResidencyVerificationStatus;
  signatureState: SignatureState;
  duplicateFlag: boolean;
  duplicateReason: string | null;
  assistedVerification: boolean;
  canEditOrWithdrawDirectly: boolean;
  postSubmissionNote: string | null;
  submittedInPackageId: string | null;
  signedAt: string;
  withdrawnAt: string | null;
  amendments: {
    id: string;
    kind: "correction" | "withdrawal" | "reconsent" | "appeal";
    postSubmission: boolean;
    reason: string | null;
    createdAt: string;
  }[];
  /** Present when the signature was already included in a formal submission package. */
  disclosureSummary?: {
    alreadyDisclosedTo: string;
    disclosedFields: string[];
    peebeeChanged: string;
    outsidePeebeeControl: string;
  } | null;
  postSubmissionRequests?: PostSubmissionRequestView[];
}

export type ExportRequestStatus =
  | "pending_approval"
  | "approved"
  | "rejected"
  | "invalidated"
  | "revoked"
  | "expired";

export interface PetitionExportRequestView {
  id: string;
  petitionId: string;
  petitionTitle?: string;
  packageId: string;
  packageCode?: string;
  versionId: string;
  versionNumber?: number;
  versionHash: string;
  packageHash: string;
  recipientAuthorityName: string;
  recipientOffice: string | null;
  purpose: string;
  fieldScope: PetitionRequiredField[];
  consentSnapshotHash: string;
  requestedByUserId: string;
  requestedByRole: string;
  status: ExportRequestStatus;
  approvedByUserId: string | null;
  approvedByRole: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  downloadCount: number;
  createdAt: string;
}

export type PostSubmissionRequestStatus =
  | "pending_review"
  | "approved_for_dispatch"
  | "dispatched_manually"
  | "acknowledged_by_authority"
  | "declined_by_authority"
  | "unresolved";

export interface PostSubmissionRequestView {
  id: string;
  petitionId: string;
  petitionTitle?: string;
  submissionId: string;
  signatureId: string;
  signerRef?: string;
  amendmentId: string;
  kind: "correction" | "withdrawal";
  recipientAuthorityName: string;
  recipientOffice: string | null;
  verifiedProcedure: string;
  minimumDisclosureSummary: string;
  status: PostSubmissionRequestStatus;
  preparedByUserId: string | null;
  reviewedByUserId: string | null;
  reviewNote: string | null;
  authorityReference: string | null;
  dispositionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthorityAdditionRequestView {
  id: string;
  petitionId: string | null;
  requestedByUserId: string;
  environment: PetitionEnvironment;
  authorityName: string;
  office: string | null;
  areaCode: string | null;
  areaLabel: string;
  level: AuthorityDirectoryEntry["level"];
  notes: string | null;
  status: "pending" | "approved" | "rejected";
  reviewedByUserId: string | null;
  reviewNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface PetitionReportView {
  id: string;
  petitionId: string;
  petitionTitle?: string;
  reporterUserId: string | null;
  category: "privacy_leak" | "impersonation" | "misleading_claim" | "unsafe_attachment" | "abuse" | "other";
  reason: string;
  status: "pending" | "reviewed" | "dismissed" | "action_taken";
  reviewedByUserId: string | null;
  reviewNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface RestrictedSignerRow {
  signatureId: string;
  signerRef: string;
  versionNumber: number;
  legalName: string;
  formattedAddress: string;
  address: StructuredUgandaAddress;
  phoneMasked: string;
  phoneStatus: PhoneVerificationStatus;
  identityStatus: IdentityVerificationStatus;
  residencyStatus: ResidencyVerificationStatus;
  signatureState: SignatureState;
  duplicateFlag: boolean;
  duplicateReason: string | null;
  assistedVerification: boolean;
  assistedNote: string | null;
  consentAssent: boolean;
  consentDisclosure: boolean;
  consentRecipient: string;
  signedAt: string;
  withdrawnAt: string | null;
}

export interface PetitionPackageView {
  id: string;
  petitionId: string;
  versionId: string;
  versionNumber: number;
  environment: PetitionEnvironment;
  packageKind: "public_summary" | "restricted_register";
  packageCode: string;
  isPracticeSample: boolean;
  legalFormatProfileId: string;
  legalFormatConfirmed: boolean;
  eligibleCount: number;
  pendingCount: number;
  withdrawnCount: number;
  integritySha256: string;
  generatedAt: string;
  downloadToken?: string;
  downloadExpiresAt?: string;
}

export interface PetitionReviewItemView {
  id: string;
  petitionId: string;
  petitionTitle: string;
  signatureId: string | null;
  signerRef: string | null;
  signerName: string | null;
  kind:
    | "duplicate_flag"
    | "shared_phone"
    | "assisted_verification"
    | "residency_check"
    | "appeal"
    | "evidence_privacy"
    | "backup_handover";
  status: "pending" | "approved" | "rejected" | "more_info_needed";
  reason: string;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface PetitionAuditLogEntry {
  id: string;
  petitionId: string;
  actorUserId: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  purpose: string | null;
  createdAt: string;
}

export interface SavedUserAddressView extends StructuredUgandaAddress {
  legalName: string;
  updatedAt: string;
}

/** Explicit allowlist shared by the printable report and the organizer's email draft. */
export function petitionResultLines(p: Pick<PublicPetitionView, "title" | "currentVersionNumber" | "environment" | "status" | "counts" | "targetSignatures">) {
  const c = p.counts;
  return [
    ...(p.environment === "practice" ? ["Practice example - simulated counts only"] : []),
    p.title.replace(/[\u0000-\u001f\u007f]/g, " "),
    "Version " + p.currentVersionNumber + " | " + (p.status === "ready" ? "Results ready" : PETITION_STATUS_LABELS[p.status]),
    "Eligible signatures: " + c.eligible + (p.targetSignatures ? " of " + p.targetSignatures + " targeted" : ""),
    "Pending review: " + c.pendingReview,
    "Withdrawn: " + c.withdrawn,
    "Ineligible: " + c.ineligible,
    "New consent required: " + c.reconsentRequired,
    "Self-declared residence: " + c.residencySelfDeclared,
    "Independently verified residence: " + c.residencyIndependentlyVerified,
    "Independently verified identity: " + c.identityIndependentlyVerified,
    "Residence and identity checks can overlap. Self-declaration does not verify identity.",
    "This summary excludes the signer register. It is not proof of formal submission.",
  ];
}

/** One recipient only. No mail headers, additional addresses or external Practice handoff. */
export function petitionResultsMailto(p: PublicPetitionView, address: string) {
  const recipient = address.trim();
  if (!p.viewerCanManage || p.environment !== "live" || p.status === "draft" ||
      recipient.length > 254 || recipient.split("@")[0]!.length > 64 ||
      !/^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(recipient)) return null;
  const body = petitionResultLines(p).join("\r\n");
  return "mailto:" + recipient + "?subject=Clarion%20petition%20results&body=" + encodeURIComponent(body);
}
