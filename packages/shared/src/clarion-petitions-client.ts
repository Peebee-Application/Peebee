import type {
  AcknowledgmentProofType,
  AuthorityAdditionRequestView,
  AuthorityDirectoryEntry,
  ClarionPetitionsConfig,
  EligibilityMode,
  PetitionAuditLogEntry,
  PetitionEnvironment,
  PetitionEvidenceView,
  PetitionExportRequestView,
  PetitionOutcomeStatus,
  PetitionPackageView,
  PetitionReportView,
  PetitionRequiredField,
  PetitionReviewItemView,
  PetitionStatus,
  PetitionSubmissionView,
  PostSubmissionRequestStatus,
  PostSubmissionRequestView,
  PublicPetitionView,
  RestrictedSignerRow,
  SavedUserAddressView,
  SignerReceiptView,
  SignerRelationship,
  SubmissionChannel,
} from "./clarion-petitions.js";
import type { StructuredUgandaAddress } from "./uganda-areas.js";

type Req = <T>(path: string, init?: RequestInit) => Promise<T>;

export interface CreatePetitionInput {
  environment?: PetitionEnvironment;
  category: string;
  title: string;
  summary: string;
  requestedAction: string;
  authorityId?: string | null;
  authorityName?: string | null;
  authorityOffice?: string | null;
  affectedAreaCode?: string | null;
  affectedAreaLabel: string;
  eligibilityMode: EligibilityMode;
  eligibilityAreaCode?: string | null;
  eligibilityAreaLabel?: string | null;
  requiredFields?: PetitionRequiredField[];
  legalFormatProfileId?: string;
  targetSignatures?: number | null;
  deadlineAt?: string | null;
  plannedSubmissionAt?: string | null;
  backupOrganizerName?: string | null;
  backupOrganizerUserId?: string | null;
  coverUrl?: string | null;
}

export interface SignPetitionInput {
  idempotencyKey:string;
  versionId:string;
  versionHash:string;
  legalName: string;
  address: StructuredUgandaAddress;
  phone: string;
  phoneProofToken?: string | null;
  practiceOtpCode?: string | null;
  assistedVerification?: boolean;
  assistedNote?: string | null;
  consentAssent: boolean;
  consentDisclosure: boolean;
  saveToProfile?: boolean;
  signerRelationship?: SignerRelationship;
}

export function clarionPetitionsMethods(request: Req) {
  return {
    // ── Public & Discovery ────────────────────────────────────────────────
    clarionPetitionsPublicConfig() {
      return request<{
        practiceEnabled: boolean;
        liveEnabled: boolean;
        liveCreationEnabled: boolean;
        livePublicationEnabled: boolean;
        liveSigningEnabled: boolean;
        guestSigningEnabled: boolean;
        assistedVerificationEnabled: boolean;
        allowedEligibilityModes: EligibilityMode[];
        allowedRequiredFields: PetitionRequiredField[];
        authoritiesDirectory: ClarionPetitionsConfig["authoritiesDirectory"];
        legalFormatProfiles: ClarionPetitionsConfig["legalFormatProfiles"];
        retentionDays: number;
        emergencyStopActive: boolean;
        emergencyStopReason: string | null;
      }>("/v1/clarion/petitions/config");
    },

    clarionPetitionsList(params?: { environment?: PetitionEnvironment; q?: string; category?: string; status?: PetitionStatus }) {
      const sp = new URLSearchParams();
      if (params?.environment) sp.set("environment", params.environment);
      if (params?.q) sp.set("q", params.q);
      if (params?.category) sp.set("category", params.category);
      if (params?.status) sp.set("status", params.status);
      const qs = sp.toString();
      return request<{ petitions: PublicPetitionView[] }>(`/v1/clarion/petitions${qs ? `?${qs}` : ""}`);
    },

    clarionPetitionGet(slugOrId: string) {
      return request<{ petition: PublicPetitionView }>(
        `/v1/clarion/petitions/${encodeURIComponent(slugOrId)}`,
      );
    },

    clarionPetitionNotices() {
      return request<{notices:{id:string;petitionId:string;slug:string;kind:string;title:string;body:string;createdAt:string;readAt:string|null}[]}>("/v1/clarion/petitions/notices");
    },
    clarionPetitionMarkNoticeRead(id:string) {
      return request<{ok:boolean}>(`/v1/clarion/petitions/notices/${encodeURIComponent(id)}/read`,{method:"POST"});
    },
    clarionPetitionsMine() {
      return request<{ petitions: PublicPetitionView[] }>("/v1/clarion/petitions/mine");
    },
    clarionPetitionsSigned() {
      return request<{ receipts: SignerReceiptView[] }>("/v1/clarion/petitions/signed");
    },

    // ── Profile Structured Address (Opt-In) ───────────────────────────────
    clarionUserAddressGet() {
      return request<{ address: SavedUserAddressView | null }>("/v1/clarion/petitions/me/address");
    },

    clarionUserAddressSave(input: StructuredUgandaAddress & { legalName: string }) {
      return request<{ address: SavedUserAddressView }>("/v1/clarion/petitions/me/address", {
        method: "PUT",
        body: JSON.stringify(input),
      });
    },

    // ── Organizer Lifecycle ───────────────────────────────────────────────
    clarionPetitionCreate(input: CreatePetitionInput) {
      return request<{ petition: PublicPetitionView }>("/v1/clarion/petitions", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },

    clarionPetitionUpdateDraft(petitionId: string, patch: Partial<CreatePetitionInput>) {
      return request<{ petition: PublicPetitionView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}`,
        { method: "PATCH", body: JSON.stringify(patch) },
      );
    },

    clarionPetitionPublish(petitionId: string) {
      return request<{ petition: PublicPetitionView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/publish`,
        { method: "POST" },
      );
    },

    clarionPetitionAmendVersion(
      petitionId: string,
      input: {
        title?: string;
        summary?: string;
        requestedAction?: string;
        authorityName?: string | null;
        authorityOffice?: string | null;
        changeReason: string;
        requiresReconsent?: boolean;
      },
    ) {
      return request<{ petition: PublicPetitionView; invalidatedConsents: number }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/versions`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionBackupRespond(petitionId: string, accept: boolean) {
      return request<{ petition: PublicPetitionView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/backup/respond`,
        { method: "POST", body: JSON.stringify({ accept }) },
      );
    },

    clarionPetitionAddEvidence(
      petitionId: string,
      input: { title: string; description?: string | null; kind: "photo" | "document"; publicUrl?: string | null },
    ) {
      return request<{ evidence: PetitionEvidenceView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/evidence`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionSetStatus(
      petitionId: string,
      input: { status: "closed" | "ready" | "not_submitted"; plannedSubmissionAt?: string | null; note?: string | null },
    ) {
      return request<{ petition: PublicPetitionView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/status`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    // ── Signing, Phone Verification, Receipt, Corrections & Withdrawals ───
    clarionPetitionRequestPhoneCode(slugOrId: string, phone: string) {
      return request<{
        challenge: string;
        expiresInSeconds: number;
        practiceCode?: string;
        mode: "practice_simulated" | "sms";
      }>(`/v1/clarion/petitions/${encodeURIComponent(slugOrId)}/phone-code`, {
        method: "POST",
        body: JSON.stringify({ phone }),
      });
    },

    clarionPetitionVerifyPhoneCode(slugOrId: string, challenge: string, code: string) {
      return request<{ proof: string; phone: string; expiresInSeconds: number }>(
        `/v1/clarion/petitions/${encodeURIComponent(slugOrId)}/phone-verify`,
        { method: "POST", body: JSON.stringify({ challenge, code }) },
      );
    },

    clarionPetitionSign(slugOrId: string, input: SignPetitionInput) {
      return request<{ receipt: SignerReceiptView; idempotentReplay: boolean }>(
        `/v1/clarion/petitions/${encodeURIComponent(slugOrId)}/sign`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionLookupReceipt(signerRef: string, receiptCode: string) {
      return request<{ receipt: SignerReceiptView }>("/v1/clarion/petitions/receipts/lookup", {
        method: "POST",
        body: JSON.stringify({ signerRef, receiptCode }),
      });
    },

    clarionPetitionUpdateReceipt(
      signerRef: string,
      input: {
        receiptCode: string;
        legalName?: string;
        address?: StructuredUgandaAddress;
        reason?: string;
      },
    ) {
      return request<{ receipt: SignerReceiptView }>(
        `/v1/clarion/petitions/receipts/${encodeURIComponent(signerRef)}/correct`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionWithdrawReceipt(signerRef: string, input: { receiptCode: string; reason?: string }) {
      return request<{ receipt: SignerReceiptView }>(
        `/v1/clarion/petitions/receipts/${encodeURIComponent(signerRef)}/withdraw`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionReconsentReceipt(signerRef:string,input:{receiptCode:string;versionId:string;versionHash:string;consentAssent:boolean;consentDisclosure:boolean}) {
      return request<{ receipt: SignerReceiptView }>(
        `/v1/clarion/petitions/receipts/${encodeURIComponent(signerRef)}/reconsent`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionAppealReceipt(signerRef: string, input: { receiptCode: string; reason: string }) {
      return request<{ reviewId: string; receipt: SignerReceiptView }>(
        `/v1/clarion/petitions/receipts/${encodeURIComponent(signerRef)}/appeal`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    // ── Restricted Register, Packages & Exports ───────────────────────────
    clarionPetitionRegister(petitionId: string, purpose: string) {
      return request<{ signers: RestrictedSignerRow[]; total: number }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/register?purpose=${encodeURIComponent(purpose)}`,
      );
    },

    clarionPetitionCreatePackage(
      petitionId: string,
      input: { packageKind: "public_summary" | "restricted_register"; purpose?: string },
    ) {
      return request<{ pkg: PetitionPackageView; downloadPath: string }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/packages`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionListPackages(petitionId: string) {
      return request<{ packages: PetitionPackageView[] }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/packages`,
      );
    },

    // ── Two-Person Restricted Export Approval, Authority Requests & Reports ─
    clarionPetitionRequestExport(
      petitionId: string,
      input: {
        purpose: string;
        recipientAuthorityName?: string;
        recipientOffice?: string | null;
        fieldScope?: PetitionRequiredField[];
      },
    ) {
      return request<{ exportRequest: PetitionExportRequestView; pkg: PetitionPackageView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/export-requests`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionListExportRequests(petitionId: string) {
      return request<{ exportRequests: PetitionExportRequestView[] }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/export-requests`,
      );
    },

    clarionPetitionIssueExportDownload(petitionId: string, exportRequestId: string) {
      return request<{ downloadPath: string; expiresAt: string; packageCode: string }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/export-requests/${encodeURIComponent(exportRequestId)}/download-link`,
        { method: "POST" },
      );
    },

    clarionPetitionRevokeExportRequest(petitionId: string, exportRequestId: string, reason?: string) {
      return request<{ exportRequest: PetitionExportRequestView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/export-requests/${encodeURIComponent(exportRequestId)}/revoke`,
        { method: "POST", body: JSON.stringify({ reason }) },
      );
    },

    clarionPetitionRequestAuthority(input: {
      petitionId?: string | null;
      environment: PetitionEnvironment;
      authorityName: string;
      office?: string | null;
      areaCode?: string | null;
      areaLabel: string;
      level: AuthorityDirectoryEntry["level"];
      notes?: string | null;
    }) {
      return request<{ authorityRequest: AuthorityAdditionRequestView }>(
        "/v1/clarion/petitions/authority-requests",
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionReport(
      petitionId: string,
      input: {
        category: PetitionReportView["category"];
        reason: string;
      },
    ) {
      return request<{ report: PetitionReportView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/report`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionPostSubmissionRequests(petitionId: string) {
      return request<{ requests: PostSubmissionRequestView[] }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/post-submission-requests`,
      );
    },

    // ── Submission, Acknowledgment, Redirection & Outcome ─────────────────
    clarionPetitionRecordSubmission(
      petitionId: string,
      input: {
        packageId: string;
        recipientAuthorityName: string;
        recipientOffice?: string | null;
        channel: SubmissionChannel;
        submittedAt?: string;
        provenanceNote?: string | null;
        followUpAt?: string | null;
      },
    ) {
      return request<{ submission: PetitionSubmissionView; petition: PublicPetitionView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/submissions`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionRecordAcknowledgment(
      petitionId: string,
      submissionId: string,
      input: {
        proofType: AcknowledgmentProofType;
        reference: string;
        note?: string | null;
        acknowledgedAt?: string;
      },
    ) {
      return request<{ submission: PetitionSubmissionView; petition: PublicPetitionView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/submissions/${encodeURIComponent(submissionId)}/acknowledge`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionRecordRedirection(
      petitionId: string,
      submissionId: string,
      input: {
        redirectedToAuthority: string;
        redirectedToOffice?: string | null;
        note?: string | null;
      },
    ) {
      return request<{ submission: PetitionSubmissionView; petition: PublicPetitionView; invalidatedConsents: number }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/submissions/${encodeURIComponent(submissionId)}/redirect`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    clarionPetitionRecordOutcome(
      petitionId: string,
      submissionId: string,
      input: {
        outcomeStatus: PetitionOutcomeStatus;
        responseSummary: string;
        followUpAt?: string | null;
      },
    ) {
      return request<{ submission: PetitionSubmissionView; petition: PublicPetitionView }>(
        `/v1/clarion/petitions/${encodeURIComponent(petitionId)}/submissions/${encodeURIComponent(submissionId)}/outcome`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    // ── Admin Settings, Queues & Audit ────────────────────────────────────
    adminClarionPetitionRetention() {
      return request<{cases:{petitionId:string;title:string;environment:string;status:string;closedAt:string;dueAt:string;holdReason:string|null;purgedAt:string|null}[]}>("/v1/admin/clarion/petitions/retention");
    },
    adminClarionPetitionRetentionHold(id:string,holdReason:string|null) {
      return request<{ok:boolean}>(`/v1/admin/clarion/petitions/retention/${encodeURIComponent(id)}/hold`,{method:"POST",body:JSON.stringify({holdReason})});
    },
    adminClarionPetitionDisposePracticeRegister(id:string) {
      return request<{counts:unknown}>(`/v1/admin/clarion/petitions/retention/${encodeURIComponent(id)}/dispose-practice`,{method:"POST",body:JSON.stringify({confirm:"DISPOSE SYNTHETIC REGISTER"})});
    },
    adminClarionPetitionsConfig() {
      return request<{
        config: ClarionPetitionsConfig;
        schemaReady: boolean;
        liveOperationsApproved: boolean;
        stats: {
          practicePetitions: number;
          livePetitions: number;
          pendingReviews: number;
          pendingEvidence: number;
          totalEligibleSignatures: number;
        };
      }>("/v1/admin/clarion/petitions/config");
    },

    adminSaveClarionPetitionsConfig(patch: Partial<ClarionPetitionsConfig>) {
      return request<{ config: ClarionPetitionsConfig }>("/v1/admin/clarion/petitions/config", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
    },

    adminClarionPetitionsReviews(status?: "pending" | "approved" | "rejected" | "more_info_needed") {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      return request<{ reviews: PetitionReviewItemView[] }>(`/v1/admin/clarion/petitions/reviews${qs}`);
    },

    adminClarionPetitionsDecideReview(
      reviewId: string,
      input: { decision: "approved" | "rejected" | "more_info_needed"; note: string },
    ) {
      return request<{ review: PetitionReviewItemView }>(
        `/v1/admin/clarion/petitions/reviews/${encodeURIComponent(reviewId)}/decide`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    adminClarionPetitionsApproveEvidence(
      evidenceId: string,
      input: { moderationStatus: "approved" | "rejected" | "redacted"; note?: string },
    ) {
      return request<{ evidence: PetitionEvidenceView }>(
        `/v1/admin/clarion/petitions/evidence/${encodeURIComponent(evidenceId)}/moderate`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    adminClarionPetitionsApproveBackupAccess(petitionId: string, approved: boolean, note?: string) {
      return request<{ petition: PublicPetitionView }>(
        `/v1/admin/clarion/petitions/${encodeURIComponent(petitionId)}/backup-access`,
        { method: "POST", body: JSON.stringify({ approved, note }) },
      );
    },

    adminClarionPetitionsAuditLog(petitionId?: string) {
      const qs = petitionId ? `?petitionId=${encodeURIComponent(petitionId)}` : "";
      return request<{ entries: PetitionAuditLogEntry[] }>(`/v1/admin/clarion/petitions/audit${qs}`);
    },

    adminClarionPetitionsExportRequests(status?: string) {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      return request<{ exportRequests: PetitionExportRequestView[] }>(
        `/v1/admin/clarion/petitions/export-requests${qs}`,
      );
    },

    adminClarionPetitionsDecideExportRequest(
      exportRequestId: string,
      input: {
        decision: "approved" | "rejected";
        note: string;
        expiresInMinutes?: number;
      },
    ) {
      return request<{ exportRequest: PetitionExportRequestView }>(
        `/v1/admin/clarion/petitions/export-requests/${encodeURIComponent(exportRequestId)}/decide`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    adminClarionPetitionsRevokeExportRequest(exportRequestId: string, reason: string) {
      return request<{ exportRequest: PetitionExportRequestView }>(
        `/v1/admin/clarion/petitions/export-requests/${encodeURIComponent(exportRequestId)}/revoke`,
        { method: "POST", body: JSON.stringify({ reason }) },
      );
    },

    adminClarionPetitionsEvidence(status?: string) {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      return request<{ evidence: (PetitionEvidenceView & { petitionTitle: string })[] }>(
        `/v1/admin/clarion/petitions/evidence${qs}`,
      );
    },

    adminClarionPetitionsAuthorityRequests(status?: string) {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      return request<{ authorityRequests: AuthorityAdditionRequestView[] }>(
        `/v1/admin/clarion/petitions/authority-requests${qs}`,
      );
    },

    adminClarionPetitionsDecideAuthorityRequest(
      requestId: string,
      input: {
        decision: "approved" | "rejected";
        note: string;
        confirmationStatus?: "verified" | "unconfirmed";
        approvedContactChannel?: string;
        confirmationEvidence?: string;
      },
    ) {
      return request<{ authorityRequest: AuthorityAdditionRequestView }>(
        `/v1/admin/clarion/petitions/authority-requests/${encodeURIComponent(requestId)}/decide`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    adminClarionPetitionsReports(status?: string) {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      return request<{ reports: PetitionReportView[] }>(
        `/v1/admin/clarion/petitions/reports${qs}`,
      );
    },

    adminClarionPetitionsDecideReport(
      reportId: string,
      input: { status: "reviewed" | "dismissed" | "action_taken"; note: string },
    ) {
      return request<{ report: PetitionReportView }>(
        `/v1/admin/clarion/petitions/reports/${encodeURIComponent(reportId)}/decide`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    adminClarionPetitionsPostSubmissionRequests(status?: string) {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      return request<{ requests: PostSubmissionRequestView[] }>(
        `/v1/admin/clarion/petitions/post-submission-requests${qs}`,
      );
    },

    adminClarionPetitionsUpdatePostSubmissionRequest(
      requestId: string,
      input: {
        status: PostSubmissionRequestStatus;
        reviewNote?: string | null;
        authorityReference?: string | null;
        dispositionNote?: string | null;
      },
    ) {
      return request<{ request: PostSubmissionRequestView }>(
        `/v1/admin/clarion/petitions/post-submission-requests/${encodeURIComponent(requestId)}`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },

    adminClarionPetitionsEmergencyStop(input: {
      active: boolean;
      reason: string;
      ownerConfirmation?: string;
    }) {
      return request<{
        emergencyStopActive: boolean;
        emergencyStopReason: string | null;
        restrictedTokenEpoch: number;
      }>("/v1/admin/clarion/petitions/emergency-stop", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
  };
}
