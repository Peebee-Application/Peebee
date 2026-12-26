export const SCHOOL_LIVE_CAPABILITY_SCOPES = [
  "sprouts",
  "foundations",
  "academy",
  "campus",
  "subscription_billing",
  "tuition_billing",
  "private_classroom",
  "classroom_recording",
  "classroom_connect",
] as const;

export type SchoolLiveCapabilityScope = (typeof SCHOOL_LIVE_CAPABILITY_SCOPES)[number];

export const SCHOOL_LIVE_CAPABILITY_LABELS: Record<SchoolLiveCapabilityScope, string> = {
  sprouts: "Sprouts Early Years & Care",
  foundations: "Foundations / Primary Stage",
  academy: "Academy / Secondary Stage",
  campus: "Campus / Tertiary & Research",
  subscription_billing: "Institutional Subscription Billing",
  tuition_billing: "School Tuition & Ledger Settlement",
  private_classroom: "Private Live Classrooms",
  classroom_recording: "Approved Private Classroom Recording",
  classroom_connect: "Classroom Connect Service Operations",
};

export type SchoolLiveAuthorizationStatus = "proposed" | "approved" | "suspended" | "revoked";

export interface SchoolLiveAuthorizationEvidence {
  institutionRegistrationRef: string;
  leadershipVerificationRef: string;
  safeguardingPolicyRef: string;
  staffVettingRef: string;
  dataProtectionRef: string;
  incidentRecoveryRef: string;
}

export interface SchoolLiveAuthorizationRecord {
  id: string;
  schoolId: string;
  schoolName?: string;
  environment: "live";
  scope: SchoolLiveCapabilityScope;
  ownerId: string;
  institutionVerificationRef: string;
  safeguardingReadinessRef: string;
  staffVerificationRef: string;
  evidence: SchoolLiveAuthorizationEvidence;
  status: SchoolLiveAuthorizationStatus;
  effective: boolean;
  expired: boolean;
  revision: number;
  proposedBy: string;
  proposedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  expiresAt: string;
  suspendedBy: string | null;
  suspendedAt: string | null;
  suspendReason: string | null;
  revokedBy: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
}

export interface SchoolLiveAuthorizationsAdminView {
  ready: boolean;
  environment: "live" | "sandbox";
  scopes: readonly SchoolLiveCapabilityScope[];
  schools: { id: string; name: string; ownerId: string; stages: string[] }[];
  authorizations: SchoolLiveAuthorizationRecord[];
}

export interface SchoolLiveAuthorizationsOwnerView {
  ready: boolean;
  environment: "live" | "sandbox";
  authorizations: SchoolLiveAuthorizationRecord[];
}

export type SchoolFundingPolicy = "owner_wallet" | "institutional_rail";
export type SchoolPaymentMethod = "wallet" | "mtn_momo" | "airtel_money" | "card" | "zero_charge";
export type SchoolPaymentIntentStatus = "pending" | "verified" | "failed" | "expired" | "cancelled";

export interface SchoolSubscriptionEntitlement {
  id: string;
  schoolId: string;
  environment: "sandbox" | "live";
  contractId: string;
  offerId: string;
  fundingPolicy: SchoolFundingPolicy;
  status: "trial" | "active" | "grace" | "expired" | "suspended" | "cancelled";
  currentCycleId: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  graceUntil: string;
  revision: number;
}

export interface SchoolSubscriptionPaymentIntent {
  id: string;
  cycleId: string;
  contractId: string;
  schoolId: string;
  environment: "sandbox" | "live";
  amountUgx: number;
  method: SchoolPaymentMethod;
  provider: string | null;
  providerRef: string | null;
  requestId: string;
  status: SchoolPaymentIntentStatus;
  failureReason: string | null;
  revision: number;
  createdAt: string;
  verifiedAt: string | null;
}

export interface SchoolTuitionPaymentIntent {
  id: string;
  obligationId: string;
  schoolId: string;
  environment: "sandbox" | "live";
  amountUgx: number;
  expectedBalanceUgx: number;
  method: "wallet" | "mtn_momo" | "airtel_money" | "card";
  provider: string | null;
  providerRef: string | null;
  requestId: string;
  receiptId: string | null;
  status: SchoolPaymentIntentStatus;
  failureReason: string | null;
  revision: number;
  createdAt: string;
  verifiedAt: string | null;
}

export interface SchoolMediaProviderConfig {
  id: string;
  environment: "sandbox" | "live";
  provider: "private_cloudflare" | "licensed_education_player" | "private_conference";
  customerDomain: string;
  signingKeyId: string;
  allowedOrigins: string[];
  maxBitrateKbps: number;
  lowBandwidthAudioOnly: boolean;
  budgetMinutesCap: number;
  tokenTtlSeconds: number;
  status: "proposed" | "approved" | "suspended" | "revoked";
  revision: number;
  proposedBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
}

export interface SchoolClassroomMediaSessionView {
  id: string;
  roomId: string;
  provider: "private_cloudflare" | "licensed_education_player" | "private_conference";
  providerInputId: string;
  recordingEnabled: boolean;
  recordingConsentVerified: boolean;
  recordingRetentionDays: number | null;
  recordingDeleteAfter: string | null;
  lowBandwidthMode: "adaptive" | "audio_only" | "interactive_only";
  status: "provisioned" | "broadcasting" | "stopped" | "revoked";
  revision: number;
  emergencyStoppedAt: string | null;
  emergencyStopReason: string | null;
}

export type SchoolClassroomConnectStatus =
  | "assessed"
  | "quoted"
  | "approved"
  | "installing"
  | "commissioned"
  | "training"
  | "active_support"
  | "closed"
  | "cancelled";

export interface SchoolClassroomConnectOrder {
  id: string;
  schoolId: string;
  environment: "sandbox" | "live";
  siteRef: string;
  pathway: "existing_equipment" | "targeted_upgrade" | "full_transformation";
  customerFundedOnly: true;
  equipmentCompatibility: {
    powerVerified: boolean;
    internetUplinkKbps: number;
    audioCaptureReady: boolean;
    cameraMountReady: boolean;
    lightingChecked: boolean;
    notes: string;
  };
  serviceQuoteUgx: number;
  equipmentBudgetEstimateUgx: number;
  installerAccountId: string | null;
  commissioningId: string | null;
  trainingCompleted: boolean;
  supportTier: "standard" | "priority" | "managed";
  supportNotes: string;
  status: SchoolClassroomConnectStatus;
  revision: number;
  proposedBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

/** Form affordance only. The API still validates the active environment and authority. */
export function validSchoolReference(environment: 'sandbox'|'live'|null, value:string, maxLength=32):boolean {
  if(environment==='sandbox')return new RegExp(`^DEMO-[A-Z0-9_-]{1,${Math.min(maxLength,50)}}$`).test(value);
  const trimmed=value.trim();
  return environment==='live' && trimmed.length>=2 && trimmed.length<=maxLength && !/^DEMO-/i.test(trimmed) && /^[A-Z0-9][A-Z0-9 .:/_-]{1,110}$/i.test(trimmed);
}
export function validSchoolTitle(environment:'sandbox'|'live'|null,value:string):boolean {
  const trimmed=value.trim();
  if(environment==='sandbox')return /^DEMO-[A-Z0-9][A-Z0-9 _-]{0,110}$/.test(trimmed);
  return environment==='live'&&trimmed.length>=3&&trimmed.length<=120&&!/^DEMO-/i.test(trimmed);
}
