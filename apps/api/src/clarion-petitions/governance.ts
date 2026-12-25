import crypto from "node:crypto";
import type {
  AuthorityAdditionRequestView,
  AuthorityDirectoryEntry,
  PetitionEnvironment,
  PetitionEvidenceView,
  PetitionExportRequestView,
  PetitionPackageView,
  PetitionReportView,
  PetitionRequiredField,
  PostSubmissionRequestStatus,
  PostSubmissionRequestView,
} from "@peebee/shared";
import { db } from "../db/client.js";
import { tablesExist } from "../lib/schema.js";
import { getClarionPetitionsConfig, saveClarionPetitionsConfig } from "./settings.js";
import {
  addPetitionAudit,
  createRestrictedPackageSnapshot,
  getPetitionBySlugOrId,
  PetitionError,
  requireLiveOperations,
  requireOrganizerOrAdmin,
  signDownloadToken,
} from "./service.js";

const GOVERNANCE_TABLES = [
  "clarion_petition_export_requests",
  "clarion_petition_post_submission_requests",
  "clarion_petition_authority_requests",
  "clarion_petition_reports",
] as const;

export async function isGovernanceSchemaReady(): Promise<boolean> {
  return tablesExist(GOVERNANCE_TABLES);
}

export async function ensureGovernanceSchemaReady(): Promise<void> {
  if (!(await isGovernanceSchemaReady())) {
    throw new PetitionError(
      "governance_schema_not_ready",
      "Clarion Petitions governance migration (0341_clarion_petitions_governance.sql) has not been applied yet.",
      503,
    );
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString("hex")}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function assertNotEmergencyStopped(): Promise<void> {
  const config = await getClarionPetitionsConfig();
  if (config.emergencyStopActive) {
    throw new PetitionError(
      "emergency_stop_active",
      `Clarion Petitions operations are temporarily suspended by administrator emergency stop${config.emergencyStopReason ? `: ${config.emergencyStopReason}` : "."} Private receipt lookup, withdrawals, and safeguarding reports remain available.`,
      503,
    );
  }
}

export async function computeConsentSnapshotHash(opts: {
  petitionId: string;
  versionId: string;
  recipientAuthorityName: string;
  recipientOffice: string | null;
  fieldScope: PetitionRequiredField[];
}): Promise<string> {
  const sigRes = await db.execute({
    sql: `SELECT id, signer_ref, version_id, signature_state, consent_text_hash, consent_recipient, consent_scope_json, consent_assent, consent_disclosure, updated_at
          FROM clarion_petition_signatures
          WHERE petition_id = ? AND version_id = ? AND signature_state = 'eligible'
          ORDER BY id ASC`,
    args: [opts.petitionId, opts.versionId],
  });
  const expectedRecipient = opts.recipientAuthorityName.trim() + (opts.recipientOffice?.trim() ? " — " + opts.recipientOffice.trim() : "");
  const expectedScope = [...new Set(opts.fieldScope)].sort();
  if (sigRes.rows.some((row) => Number(row.consent_assent) !== 1 ||
      Number(row.consent_disclosure) !== 1 || String(row.consent_recipient) !== expectedRecipient ||
      JSON.stringify([...new Set(safeJsonParse<PetitionRequiredField[]>(row.consent_scope_json, []))].sort()) !== JSON.stringify(expectedScope))) {
    throw new PetitionError("consent_snapshot_mismatch", "An eligible signature does not match the recipient and scope of this register. Review consent before export.", 409);
  }
  const payload = {
    petitionId: opts.petitionId,
    versionId: opts.versionId,
    recipientAuthorityName: opts.recipientAuthorityName.trim(),
    recipientOffice: (opts.recipientOffice ?? "").trim(),
    fieldScope: [...opts.fieldScope].sort(),
    signers: sigRes.rows.map((r) => ({
      id: String(r.id),
      signerRef: String(r.signer_ref),
      state: String(r.signature_state),
      consentHash: String(r.consent_text_hash),
      recipient: String(r.consent_recipient),
      scope: String(r.consent_scope_json),
      updatedAt: String(r.updated_at),
    })),
  };
  return sha256Hex(JSON.stringify(payload));
}

function mapExportRequestRow(r: Record<string, unknown>): PetitionExportRequestView {
  return {
    id: String(r.id),
    petitionId: String(r.petition_id),
    petitionTitle: r.petition_title ? String(r.petition_title) : undefined,
    packageId: String(r.package_id),
    packageCode: r.package_code ? String(r.package_code) : undefined,
    versionId: String(r.version_id),
    versionNumber: r.version_number != null ? Number(r.version_number) : undefined,
    versionHash: String(r.version_hash),
    packageHash: String(r.package_hash),
    recipientAuthorityName: String(r.recipient_authority_name),
    recipientOffice: r.recipient_office ? String(r.recipient_office) : null,
    purpose: String(r.purpose),
    fieldScope: safeJsonParse<PetitionRequiredField[]>(r.field_scope_json, []),
    consentSnapshotHash: String(r.consent_snapshot_hash),
    requestedByUserId: String(r.requested_by_user_id),
    requestedByRole: String(r.requested_by_role),
    status: String(r.status) as PetitionExportRequestView["status"],
    approvedByUserId: r.approved_by_user_id ? String(r.approved_by_user_id) : null,
    approvedByRole: r.approved_by_role ? String(r.approved_by_role) : null,
    decisionNote: r.decision_note ? String(r.decision_note) : null,
    decidedAt: r.decided_at ? String(r.decided_at) : null,
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    revokedAt: r.revoked_at ? String(r.revoked_at) : null,
    revocationReason: r.revocation_reason ? String(r.revocation_reason) : null,
    downloadCount: Number(r.download_count ?? 0),
    createdAt: String(r.created_at),
  };
}

export async function invalidateStaleExportRequests(petitionId: string, reason: string): Promise<number> {
  if (!(await isGovernanceSchemaReady())) return 0;
  const res = await db.execute({
    sql: `UPDATE clarion_petition_export_requests
          SET status = 'invalidated',
              revocation_reason = COALESCE(revocation_reason, ?),
              revoked_at = COALESCE(revoked_at, datetime('now'))
          WHERE petition_id = ? AND status IN ('pending_approval', 'approved')`,
    args: [reason.slice(0, 300), petitionId],
  });
  return Number(res.rowsAffected ?? 0);
}

/**
 * Step 1 of mandatory two-person restricted-register disclosure control:
 * Organizer or authorized preparer requests an exact versioned package for
 * a confirmed recipient, purpose, and approved field scope.
 */
export async function requestRestrictedRegisterExport(
  petitionId: string,
  actor: { userId: string; role: string },
  input: {
    purpose: string;
    recipientAuthorityName?: string;
    recipientOffice?: string | null;
    fieldScope?: PetitionRequiredField[];
  },
  ipHash?: string | null,
): Promise<{ exportRequest: PetitionExportRequestView; pkg: PetitionPackageView }> {
  await ensureGovernanceSchemaReady();
  await assertNotEmergencyStopped();
  await requireOrganizerOrAdmin(petitionId, actor, { requireRegisterAccess: true });

  const petition = await getPetitionBySlugOrId(petitionId, actor);
  requireLiveOperations(petition.environment);

  if (petition.status === "draft") {
    throw new PetitionError("draft_cannot_export_register", "Cannot request a restricted signer register for a draft petition.", 409);
  }
  const recipientAuthorityName = (petition.authorityName || "").trim();
  const recipientOffice = petition.authorityOffice?.trim() || null;
  if (!recipientAuthorityName || (petition.environment === "live" && petition.authorityStatus !== "verified")) {
    throw new PetitionError(
      "unresolved_recipient",
      "A confirmed receiving authority is required before requesting a restricted signer register export.",
      409,
    );
  }

  // The immutable register PDF contains the version's full consented field scope.
  // Until the renderer supports field projection, never approve a different or
  // smaller scope under a misleading label, or substitute a different recipient.
  if ((input.recipientAuthorityName !== undefined && input.recipientAuthorityName.trim() !== recipientAuthorityName) ||
      (input.recipientOffice !== undefined && (input.recipientOffice?.trim() || null) !== recipientOffice)) {
    throw new PetitionError("recipient_consent_mismatch", "The receiver must match the petition version's consented authority and office.", 409);
  }
  const requestedScope = [...new Set(petition.requiredFields)];
  if (!requestedScope.length || (input.fieldScope !== undefined &&
      (input.fieldScope.length !== requestedScope.length || new Set(input.fieldScope).size !== requestedScope.length ||
       input.fieldScope.some((field) => !requestedScope.includes(field))))) {
    throw new PetitionError("invalid_field_scope", "This register exports only the exact consented field scope of the current petition version.", 400);
  }

  const snapshotOptions = {
    petitionId,
    versionId: petition.currentVersionId,
    recipientAuthorityName,
    recipientOffice,
    fieldScope: requestedScope,
  };
  const consentSnapshotHash = await computeConsentSnapshotHash(snapshotOptions);
  const pkg = await createRestrictedPackageSnapshot(petitionId, actor, {
    purpose: input.purpose.trim(),
    ipHash,
  });

  if (pkg.versionId !== petition.currentVersionId ||
      await computeConsentSnapshotHash(snapshotOptions) !== consentSnapshotHash) {
    throw new PetitionError("export_request_stale", "Petition version or consent changed while preparing the register. Request a fresh export.", 409);
  }

  const reqId = makeId("pexr");
  await db.execute({
    sql: `INSERT INTO clarion_petition_export_requests (
            id, petition_id, package_id, version_id, version_hash, package_hash,
            recipient_authority_name, recipient_office, purpose, field_scope_json,
            consent_snapshot_hash, requested_by_user_id, requested_by_role, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval')`,
    args: [
      reqId,
      petitionId,
      pkg.id,
      petition.currentVersionId,
      petition.currentVersionHash,
      pkg.integritySha256,
      recipientAuthorityName,
      recipientOffice,
      input.purpose.trim().slice(0, 300),
      JSON.stringify(requestedScope),
      consentSnapshotHash,
      actor.userId,
      actor.role,
    ],
  });

  await addPetitionAudit({
    petitionId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "restricted_export_requested",
    targetType: "export_request",
    targetId: reqId,
    purpose: input.purpose.trim().slice(0, 300),
    ipHash,
    details: {
      packageId: pkg.id,
      packageHash: pkg.integritySha256,
      recipientAuthorityName,
      fieldScope: requestedScope,
    },
  });

  const rowRes = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title, k.package_code, k.version_number
          FROM clarion_petition_export_requests r
          JOIN clarion_petitions p ON p.id = r.petition_id
          JOIN clarion_petition_packages k ON k.id = r.package_id
          WHERE r.id = ? LIMIT 1`,
    args: [reqId],
  });

  return {
    exportRequest: mapExportRequestRow(rowRes.rows[0] as Record<string, unknown>),
    pkg,
  };
}

export async function listExportRequestsForPetition(
  petitionId: string,
  actor: { userId: string; role: string },
): Promise<PetitionExportRequestView[]> {
  if (!(await isGovernanceSchemaReady())) return [];
  await requireOrganizerOrAdmin(petitionId, actor, { allowAcceptedBackup: true });
  const res = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title, k.package_code, k.version_number
          FROM clarion_petition_export_requests r
          JOIN clarion_petitions p ON p.id = r.petition_id
          JOIN clarion_petition_packages k ON k.id = r.package_id
          WHERE r.petition_id = ?
          ORDER BY r.created_at DESC LIMIT 30`,
    args: [petitionId],
  });
  return res.rows.map((row) => mapExportRequestRow(row as Record<string, unknown>));
}

export async function listAdminExportRequests(status?: string): Promise<PetitionExportRequestView[]> {
  if (!(await isGovernanceSchemaReady())) return [];
  const where = status ? "WHERE r.status = ?" : "";
  const args = status ? [status] : [];
  const res = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title, k.package_code, k.version_number
          FROM clarion_petition_export_requests r
          JOIN clarion_petitions p ON p.id = r.petition_id
          JOIN clarion_petition_packages k ON k.id = r.package_id
          ${where}
          ORDER BY r.created_at DESC LIMIT 100`,
    args,
  });
  return res.rows.map((row) => mapExportRequestRow(row as Record<string, unknown>));
}

/**
 * Step 2 of mandatory two-person restricted-register disclosure control:
 * A separately authorized, independently verified reviewer who did NOT prepare
 * or request the export approves or rejects the specific disclosure.
 */
export async function decideRestrictedExportRequest(
  exportRequestId: string,
  reviewer: { userId: string; role: string },
  input: { decision: "approved" | "rejected"; note: string; expiresInMinutes?: number },
  ipHash?: string | null,
): Promise<PetitionExportRequestView> {
  await ensureGovernanceSchemaReady();
  await assertNotEmergencyStopped();
  if (reviewer.role !== "admin") {
    throw new PetitionError("forbidden", "An independently authorized reviewer with settings permission is required.", 403);
  }

  const res = await db.execute({
    sql: `SELECT r.*, p.current_version_id, p.environment, p.authority_name, p.authority_office, p.required_fields_json,
                 k.integrity_sha256 AS current_pkg_hash
          FROM clarion_petition_export_requests r
          JOIN clarion_petitions p ON p.id = r.petition_id
          JOIN clarion_petition_packages k ON k.id = r.package_id
          WHERE r.id = ? LIMIT 1`,
    args: [exportRequestId],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new PetitionError("not_found", "Export request not found.", 404);

  if (String(row.requested_by_user_id) === reviewer.userId) {
    throw new PetitionError(
      "self_approval_forbidden",
      "Two-person control violation: the requester cannot approve their own restricted-register export.",
      403,
    );
  }
  if (String(row.status) !== "pending_approval") {
    throw new PetitionError("already_decided", `Export request is already ${String(row.status)}.`, 409);
  }

  const petitionId = String(row.petition_id);
  const fieldScope = safeJsonParse<PetitionRequiredField[]>(row.field_scope_json, []);

  if (input.decision === "approved") {
    requireLiveOperations(String(row.environment));
    assertExportRecipientAndScope(row, fieldScope);
    // Verify package hash, version, and live consent snapshot still match
    if (String(row.current_version_id) !== String(row.version_id) || String(row.current_pkg_hash) !== String(row.package_hash)) {
      await db.execute({
        sql: "UPDATE clarion_petition_export_requests SET status = 'invalidated', decision_note = 'Petition version or package hash changed before approval.' WHERE id = ?",
        args: [exportRequestId],
      });
      throw new PetitionError("export_request_stale", "Petition version or package hash changed. Request a fresh export.", 409);
    }

    const currentSnapshot = await computeConsentSnapshotHash({
      petitionId,
      versionId: String(row.version_id),
      recipientAuthorityName: String(row.recipient_authority_name),
      recipientOffice: row.recipient_office ? String(row.recipient_office) : null,
      fieldScope,
    });
    if (currentSnapshot !== String(row.consent_snapshot_hash)) {
      await db.execute({
        sql: "UPDATE clarion_petition_export_requests SET status = 'invalidated', decision_note = 'Consent or eligibility snapshot changed before approval.' WHERE id = ?",
        args: [exportRequestId],
      });
      throw new PetitionError(
        "consent_snapshot_changed",
        "Signer consent or eligibility changed after this export was requested. Prepare a fresh package.",
        409,
      );
    }

    const config = await getClarionPetitionsConfig();
    const ttlMinutes = Math.max(2, Math.min(60, input.expiresInMinutes ?? config.registerExportTtlMinutes));
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();

    await assertNotEmergencyStopped();
    const decision = await db.execute({
      sql: `UPDATE clarion_petition_export_requests
            SET status = 'approved', approved_by_user_id = ?, approved_by_role = ?,
                decision_note = ?, decided_at = datetime('now'), expires_at = ?
            WHERE id = ? AND status = 'pending_approval'`,
      args: [reviewer.userId, reviewer.role, input.note.trim().slice(0, 400), expiresAt, exportRequestId],
    });
    if (decision.rowsAffected !== 1) throw new PetitionError("already_decided", "Export request changed before approval.", 409);
  } else {
    const decision = await db.execute({
      sql: `UPDATE clarion_petition_export_requests
            SET status = 'rejected', approved_by_user_id = ?, approved_by_role = ?,
                decision_note = ?, decided_at = datetime('now')
            WHERE id = ? AND status = 'pending_approval'`,
      args: [reviewer.userId, reviewer.role, input.note.trim().slice(0, 400), exportRequestId],
    });
    if (decision.rowsAffected !== 1) throw new PetitionError("already_decided", "Export request changed before rejection.", 409);
  }

  await addPetitionAudit({
    petitionId,
    actorUserId: reviewer.userId,
    actorRole: reviewer.role,
    action: input.decision === "approved" ? "restricted_export_approved" : "restricted_export_rejected",
    targetType: "export_request",
    targetId: exportRequestId,
    purpose: input.note.trim().slice(0, 300),
    ipHash,
    details: {
      packageId: String(row.package_id),
      packageHash: String(row.package_hash),
      recipientAuthorityName: String(row.recipient_authority_name),
    },
  });

  const updated = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title, k.package_code, k.version_number
          FROM clarion_petition_export_requests r
          JOIN clarion_petitions p ON p.id = r.petition_id
          JOIN clarion_petition_packages k ON k.id = r.package_id
          WHERE r.id = ? LIMIT 1`,
    args: [exportRequestId],
  });
  return mapExportRequestRow(updated.rows[0] as Record<string, unknown>);
}

export async function revokeRestrictedExportRequest(
  exportRequestId: string,
  actor: { userId: string; role: string },
  reason: string,
  ipHash?: string | null,
): Promise<PetitionExportRequestView> {
  await ensureGovernanceSchemaReady();
  const res = await db.execute({
    sql: "SELECT * FROM clarion_petition_export_requests WHERE id = ? LIMIT 1",
    args: [exportRequestId],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new PetitionError("not_found", "Export request not found.", 404);

  const petitionId = String(row.petition_id);
  if (actor.role !== "admin") {
    await requireOrganizerOrAdmin(petitionId, actor, { requireRegisterAccess: true });
  }

  await db.execute({
    sql: `UPDATE clarion_petition_export_requests
          SET status = 'revoked', revoked_at = datetime('now'), revoked_by_user_id = ?, revocation_reason = ?
          WHERE id = ? AND status IN ('pending_approval', 'approved')`,
    args: [actor.userId, reason.trim().slice(0, 300) || "Revoked by authorized account", exportRequestId],
  });

  await addPetitionAudit({
    petitionId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "restricted_export_revoked",
    targetType: "export_request",
    targetId: exportRequestId,
    purpose: reason.trim().slice(0, 300) || "Revoked",
    ipHash,
  });

  const updated = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title, k.package_code, k.version_number
          FROM clarion_petition_export_requests r
          JOIN clarion_petitions p ON p.id = r.petition_id
          JOIN clarion_petition_packages k ON k.id = r.package_id
          WHERE r.id = ? LIMIT 1`,
    args: [exportRequestId],
  });
  return mapExportRequestRow(updated.rows[0] as Record<string, unknown>);
}

/**
 * Validates that an approved export request is still active, non-expired,
 * non-revoked, matches the requester, and matches the live consent snapshot.
 */
function assertExportRecipientAndScope(row: Record<string, unknown>, fieldScope: PetitionRequiredField[]): void {
  const scope = [...new Set(safeJsonParse<PetitionRequiredField[]>(row.required_fields_json, []))].sort();
  if (String(row.recipient_authority_name) !== String(row.authority_name) ||
      (row.recipient_office || null) !== (row.authority_office || null) ||
      !scope.length || JSON.stringify([...fieldScope].sort()) !== JSON.stringify(scope)) {
    throw new PetitionError("export_scope_stale", "The approved register must match the current consented recipient and full field scope. Request a fresh export.", 409);
  }
}

export async function validateApprovedExportForDownload(opts: {
  exportRequestId: string;
  packageId: string;
  actorUserId: string;
  countDownload?: boolean;
}): Promise<{ petitionId: string; packageId: string; recipientAuthorityName: string }> {
  await ensureGovernanceSchemaReady();
  await assertNotEmergencyStopped();

  const res = await db.execute({
    sql: `SELECT r.*, p.current_version_id, p.environment, p.authority_name, p.authority_office, p.required_fields_json,
                 k.integrity_sha256 AS current_pkg_hash
          FROM clarion_petition_export_requests r
          JOIN clarion_petitions p ON p.id = r.petition_id
          JOIN clarion_petition_packages k ON k.id = r.package_id
          WHERE r.id = ? LIMIT 1`,
    args: [opts.exportRequestId],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row || String(row.package_id) !== opts.packageId) {
    throw new PetitionError("export_approval_invalid", "Restricted export approval not found or package mismatch.", 403);
  }
  if (String(row.requested_by_user_id) !== opts.actorUserId) {
    throw new PetitionError("forbidden", "Only the authorized requester account may download this approved export.", 403);
  }
  if (!row.approved_by_user_id || String(row.approved_by_user_id) === String(row.requested_by_user_id)) {
    throw new PetitionError("self_approval_forbidden", "Independent two-person approval is required.", 403);
  }
  if (String(row.status) !== "approved") {
    throw new PetitionError("export_not_approved", `Restricted export is ${String(row.status)} and cannot be downloaded.`, 403);
  }
  if (!row.expires_at || Date.parse(String(row.expires_at)) <= Date.now()) {
    await db.execute({
      sql: "UPDATE clarion_petition_export_requests SET status = 'expired' WHERE id = ? AND status = 'approved'",
      args: [opts.exportRequestId],
    });
    throw new PetitionError("export_approval_expired", "Restricted export approval has expired. Request fresh approval.", 403);
  }
  if (String(row.current_version_id) !== String(row.version_id) || String(row.current_pkg_hash) !== String(row.package_hash)) {
    await db.execute({
      sql: "UPDATE clarion_petition_export_requests SET status = 'invalidated', revocation_reason = 'Version or package hash changed.' WHERE id = ?",
      args: [opts.exportRequestId],
    });
    throw new PetitionError("export_request_stale", "Petition changed since approval. Request fresh approval.", 409);
  }

  const fieldScope = safeJsonParse<PetitionRequiredField[]>(row.field_scope_json, []);
  requireLiveOperations(String(row.environment));
  assertExportRecipientAndScope(row, fieldScope);
  const currentSnapshot = await computeConsentSnapshotHash({
    petitionId: String(row.petition_id),
    versionId: String(row.version_id),
    recipientAuthorityName: String(row.recipient_authority_name),
    recipientOffice: row.recipient_office ? String(row.recipient_office) : null,
    fieldScope,
  });
  if (currentSnapshot !== String(row.consent_snapshot_hash)) {
    await db.execute({
      sql: "UPDATE clarion_petition_export_requests SET status = 'invalidated', revocation_reason = 'Consent or withdrawal changed before download.' WHERE id = ?",
      args: [opts.exportRequestId],
    });
    throw new PetitionError("consent_snapshot_changed", "Signatures or consent changed since approval. Request fresh approval.", 409);
  }

  await assertNotEmergencyStopped();
  if (opts.countDownload !== false) {
    const updated = await db.execute({
      sql: "UPDATE clarion_petition_export_requests SET download_count = download_count + 1 WHERE id = ? AND status = 'approved' AND julianday(expires_at) > julianday('now')",
      args: [opts.exportRequestId],
    });
    if (updated.rowsAffected !== 1) {
      throw new PetitionError("export_not_approved", "The export approval has been revoked, changed or expired.", 403);
    }
  }

  return {
    petitionId: String(row.petition_id),
    packageId: String(row.package_id),
    recipientAuthorityName: String(row.recipient_authority_name),
  };
}

export async function issueApprovedExportDownloadLink(
  petitionId: string,
  exportRequestId: string,
  actor: { userId: string; role: string },
  ipHash?: string | null,
): Promise<{ downloadPath: string; expiresAt: string; packageCode: string }> {
  await ensureGovernanceSchemaReady();
  await assertNotEmergencyStopped();
  await requireOrganizerOrAdmin(petitionId, actor, { requireRegisterAccess: true });

  const res = await db.execute({
    sql: `SELECT r.*, k.package_code FROM clarion_petition_export_requests r
          JOIN clarion_petition_packages k ON k.id = r.package_id
          WHERE r.id = ? AND r.petition_id = ? LIMIT 1`,
    args: [exportRequestId, petitionId],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new PetitionError("not_found", "Export request not found.", 404);

  // Validate approval without incrementing download_count yet (increment happens on actual PDF download)
  if (String(row.requested_by_user_id) !== actor.userId) {
    throw new PetitionError("forbidden", "Only the authorized requester account may issue a download link for this approval.", 403);
  }
  if (String(row.status) !== "approved" || !row.expires_at || Date.parse(String(row.expires_at)) <= Date.now()) {
    throw new PetitionError("export_not_approved", "This restricted export does not have an active, unexpired independent approval.", 403);
  }

  const config = await getClarionPetitionsConfig();
  const exp = Math.min(Date.parse(String(row.expires_at)), Date.now() + config.registerExportTtlMinutes * 60 * 1000);
  const token = signDownloadToken({
    packageId: String(row.package_id),
    packageKind: "restricted_register",
    actorId: actor.userId,
    exportRequestId,
    tokenEpoch: config.restrictedTokenEpoch,
    exp,
  });

  await addPetitionAudit({
    petitionId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "restricted_export_link_issued",
    targetType: "export_request",
    targetId: exportRequestId,
    purpose: "Short-lived nonpublic restricted register download link issued",
    ipHash,
  });

  return {
    downloadPath: `/v1/clarion/petitions/packages/${encodeURIComponent(String(row.package_id))}/download?token=${encodeURIComponent(token)}`,
    expiresAt: new Date(exp).toISOString(),
    packageCode: String(row.package_code),
  };
}

// ── Post-Submission Authority Correction / Withdrawal Requests ──────────────

export async function recordPostSubmissionAuthorityRequest(opts: {
  petitionId: string;
  packageId: string;
  signatureId: string;
  amendmentId: string;
  kind: "correction" | "withdrawal";
  signerRef: string;
  reason: string;
}): Promise<void> {
  if (!(await isGovernanceSchemaReady())) return;
  const subRes = await db.execute({
    sql: "SELECT id, recipient_authority_name, recipient_office, channel FROM clarion_petition_submissions WHERE package_id = ? ORDER BY created_at DESC LIMIT 1",
    args: [opts.packageId],
  });
  const sub = subRes.rows[0] as Record<string, unknown> | undefined;
  if (!sub) return;

  const recipientAuthorityName = String(sub.recipient_authority_name);
  const recipientOffice = sub.recipient_office ? String(sub.recipient_office) : null;
  const verifiedProcedure = `Manual documented ${opts.kind} addendum via confirmed ${String(sub.channel).replace(/_/g, " ")} procedure for ${recipientAuthorityName}. Peebee never contacts authorities automatically.`;
  const minimumDisclosureSummary = `Signer ref ${opts.signerRef} requested post-submission ${opts.kind} (${opts.reason.slice(0, 140)}). Disclose only reference and requested change to confirmed recipient after independent review.`;

  await db.execute({
    sql: `INSERT INTO clarion_petition_post_submission_requests (
            id, petition_id, submission_id, signature_id, amendment_id, kind,
            recipient_authority_name, recipient_office, verified_procedure,
            minimum_disclosure_summary, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review')`,
    args: [
      makeId("ppsr"),
      opts.petitionId,
      String(sub.id),
      opts.signatureId,
      opts.amendmentId,
      opts.kind,
      recipientAuthorityName,
      recipientOffice,
      verifiedProcedure,
      minimumDisclosureSummary,
    ],
  });
}

function mapPostSubmissionRow(r: Record<string, unknown>): PostSubmissionRequestView {
  return {
    id: String(r.id),
    petitionId: String(r.petition_id),
    petitionTitle: r.petition_title ? String(r.petition_title) : undefined,
    submissionId: String(r.submission_id),
    signatureId: String(r.signature_id),
    signerRef: r.signer_ref ? String(r.signer_ref) : undefined,
    amendmentId: String(r.amendment_id),
    kind: String(r.kind) as "correction" | "withdrawal",
    recipientAuthorityName: String(r.recipient_authority_name),
    recipientOffice: r.recipient_office ? String(r.recipient_office) : null,
    verifiedProcedure: String(r.verified_procedure),
    minimumDisclosureSummary: String(r.minimum_disclosure_summary),
    status: String(r.status) as PostSubmissionRequestStatus,
    preparedByUserId: r.prepared_by_user_id ? String(r.prepared_by_user_id) : null,
    reviewedByUserId: r.reviewed_by_user_id ? String(r.reviewed_by_user_id) : null,
    reviewNote: r.review_note ? String(r.review_note) : null,
    authorityReference: r.authority_reference ? String(r.authority_reference) : null,
    dispositionNote: r.disposition_note ? String(r.disposition_note) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export async function listPostSubmissionRequestsBySignature(signatureId: string): Promise<PostSubmissionRequestView[]> {
  if (!(await isGovernanceSchemaReady())) return [];
  const res = await db.execute({
    sql: `SELECT r.*, s.signer_ref FROM clarion_petition_post_submission_requests r
          JOIN clarion_petition_signatures s ON s.id = r.signature_id
          WHERE r.signature_id = ? ORDER BY r.created_at DESC`,
    args: [signatureId],
  });
  return res.rows.map((row) => mapPostSubmissionRow(row as Record<string, unknown>));
}

export async function listPostSubmissionRequests(opts?: {
  petitionId?: string;
  status?: string;
}): Promise<PostSubmissionRequestView[]> {
  if (!(await isGovernanceSchemaReady())) return [];
  const clauses: string[] = [];
  const args: string[] = [];
  if (opts?.petitionId) {
    clauses.push("r.petition_id = ?");
    args.push(opts.petitionId);
  }
  if (opts?.status) {
    clauses.push("r.status = ?");
    args.push(opts.status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const res = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title, s.signer_ref
          FROM clarion_petition_post_submission_requests r
          JOIN clarion_petitions p ON p.id = r.petition_id
          JOIN clarion_petition_signatures s ON s.id = r.signature_id
          ${where}
          ORDER BY r.created_at DESC LIMIT 100`,
    args,
  });
  return res.rows.map((row) => mapPostSubmissionRow(row as Record<string, unknown>));
}

export async function updatePostSubmissionRequest(
  requestId: string,
  reviewer: { userId: string; role: string },
  input: {
    status: PostSubmissionRequestStatus;
    reviewNote?: string | null;
    authorityReference?: string | null;
    dispositionNote?: string | null;
  },
): Promise<PostSubmissionRequestView> {
  await ensureGovernanceSchemaReady();
  const res = await db.execute({
    sql: "SELECT * FROM clarion_petition_post_submission_requests WHERE id = ? LIMIT 1",
    args: [requestId],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new PetitionError("not_found", "Post-submission request not found.", 404);

  if (input.status === "approved_for_dispatch" && row.prepared_by_user_id && String(row.prepared_by_user_id) === reviewer.userId) {
    throw new PetitionError("self_approval_forbidden", "Independent reviewer required to approve post-submission disclosure.", 403);
  }
  if (input.status === "acknowledged_by_authority" && !(input.authorityReference?.trim())) {
    throw new PetitionError("reference_required", "Record the authority reference or receipt before marking acknowledged.", 400);
  }

  await db.execute({
    sql: `UPDATE clarion_petition_post_submission_requests
          SET status = ?,
              reviewed_by_user_id = COALESCE(?, reviewed_by_user_id),
              review_note = COALESCE(?, review_note),
              authority_reference = COALESCE(?, authority_reference),
              disposition_note = COALESCE(?, disposition_note),
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      input.status,
      reviewer.userId,
      input.reviewNote?.trim() || null,
      input.authorityReference?.trim() || null,
      input.dispositionNote?.trim() || null,
      requestId,
    ],
  });

  await addPetitionAudit({
    petitionId: String(row.petition_id),
    actorUserId: reviewer.userId,
    actorRole: reviewer.role,
    action: `post_submission_request_${input.status}`,
    targetType: "post_submission_request",
    targetId: requestId,
    purpose: input.dispositionNote?.trim() || input.reviewNote?.trim() || `Updated status to ${input.status}`,
    details: { authorityReference: input.authorityReference?.trim() || null },
  });

  const updated = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title, s.signer_ref
          FROM clarion_petition_post_submission_requests r
          JOIN clarion_petitions p ON p.id = r.petition_id
          JOIN clarion_petition_signatures s ON s.id = r.signature_id
          WHERE r.id = ? LIMIT 1`,
    args: [requestId],
  });
  return mapPostSubmissionRow(updated.rows[0] as Record<string, unknown>);
}

// ── Staff-Reviewed Authority Addition Requests ──────────────────────────────

function mapAuthorityRequestRow(r: Record<string, unknown>): AuthorityAdditionRequestView {
  return {
    id: String(r.id),
    petitionId: r.petition_id ? String(r.petition_id) : null,
    requestedByUserId: String(r.requested_by_user_id),
    environment: String(r.environment) as PetitionEnvironment,
    authorityName: String(r.authority_name),
    office: r.office ? String(r.office) : null,
    areaCode: r.area_code ? String(r.area_code) : null,
    areaLabel: String(r.area_label),
    level: String(r.level) as AuthorityDirectoryEntry["level"],
    notes: r.notes ? String(r.notes) : null,
    status: String(r.status) as AuthorityAdditionRequestView["status"],
    reviewedByUserId: r.reviewed_by_user_id ? String(r.reviewed_by_user_id) : null,
    reviewNote: r.review_note ? String(r.review_note) : null,
    createdAt: String(r.created_at),
    decidedAt: r.decided_at ? String(r.decided_at) : null,
  };
}

export async function createAuthorityAdditionRequest(
  actor: { userId: string; role: string },
  input: {
    petitionId?: string | null;
    environment: PetitionEnvironment;
    authorityName: string;
    office?: string | null;
    areaCode?: string | null;
    areaLabel: string;
    level: AuthorityDirectoryEntry["level"];
    notes?: string | null;
  },
): Promise<AuthorityAdditionRequestView> {
  await ensureGovernanceSchemaReady();
  const id = makeId("parq");
  await db.execute({
    sql: `INSERT INTO clarion_petition_authority_requests (
            id, petition_id, requested_by_user_id, environment, authority_name,
            office, area_code, area_label, level, notes, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    args: [
      id,
      input.petitionId ?? null,
      actor.userId,
      input.environment,
      input.authorityName.trim().slice(0, 140),
      input.office?.trim().slice(0, 140) || null,
      input.areaCode?.trim().slice(0, 32) || null,
      input.areaLabel.trim().slice(0, 120),
      input.level,
      input.notes?.trim().slice(0, 500) || null,
    ],
  });
  const res = await db.execute({ sql: "SELECT * FROM clarion_petition_authority_requests WHERE id = ? LIMIT 1", args: [id] });
  return mapAuthorityRequestRow(res.rows[0] as Record<string, unknown>);
}

export async function listAuthorityAdditionRequests(status?: string): Promise<AuthorityAdditionRequestView[]> {
  if (!(await isGovernanceSchemaReady())) return [];
  const where = status ? "WHERE status = ?" : "";
  const args = status ? [status] : [];
  const res = await db.execute({
    sql: `SELECT * FROM clarion_petition_authority_requests ${where} ORDER BY created_at DESC LIMIT 100`,
    args,
  });
  return res.rows.map((r) => mapAuthorityRequestRow(r as Record<string, unknown>));
}

export async function decideAuthorityAdditionRequest(
  requestId: string,
  adminUserId: string,
  input: {
    decision: "approved" | "rejected";
    note: string;
    confirmationStatus?: "verified" | "unconfirmed";
    approvedContactChannel?: string;
    confirmationEvidence?: string;
  },
): Promise<AuthorityAdditionRequestView> {
  await ensureGovernanceSchemaReady();
  const res = await db.execute({ sql: "SELECT * FROM clarion_petition_authority_requests WHERE id = ? LIMIT 1", args: [requestId] });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new PetitionError("not_found", "Authority request not found.", 404);
  if (String(row.status) !== "pending") throw new PetitionError("already_decided", "Authority request already decided.", 409);

  await db.execute({
    sql: `UPDATE clarion_petition_authority_requests
          SET status = ?, reviewed_by_user_id = ?, review_note = ?, decided_at = datetime('now')
          WHERE id = ?`,
    args: [input.decision, adminUserId, input.note.trim().slice(0, 400), requestId],
  });

  if (input.decision === "approved") {
    const config = await getClarionPetitionsConfig();
    const authId = `auth-${crypto.randomBytes(4).toString("hex")}`;
    const entry: AuthorityDirectoryEntry = {
      id: authId,
      name: String(row.authority_name),
      office: String(row.office ?? ""),
      areaCode: String(row.area_code ?? ""),
      areaLabel: String(row.area_label),
      level: String(row.level) as AuthorityDirectoryEntry["level"],
      confirmationStatus: input.confirmationStatus ?? "unconfirmed",
      acceptedFormatProfileId:
        String(row.level) === "parliament" ? "ug-parliament-rule31-unconfirmed" : "ug-local-council-unconfirmed",
      notes: input.note.trim().slice(0, 500),
      environment: String(row.environment) as PetitionEnvironment,
      approvedContactChannel: input.approvedContactChannel?.trim() || undefined,
      confirmationEvidence: input.confirmationEvidence?.trim() || undefined,
      reviewedAt: new Date().toISOString().slice(0, 10),
    };
    await saveClarionPetitionsConfig({
      authoritiesDirectory: [entry, ...config.authoritiesDirectory],
    });
  }

  const updated = await db.execute({ sql: "SELECT * FROM clarion_petition_authority_requests WHERE id = ? LIMIT 1", args: [requestId] });
  return mapAuthorityRequestRow(updated.rows[0] as Record<string, unknown>);
}

// ── Lawful Petition Abuse / Privacy Reporting ───────────────────────────────

function mapReportRow(r: Record<string, unknown>): PetitionReportView {
  return {
    id: String(r.id),
    petitionId: String(r.petition_id),
    petitionTitle: r.petition_title ? String(r.petition_title) : undefined,
    reporterUserId: r.reporter_user_id ? String(r.reporter_user_id) : null,
    category: String(r.category) as PetitionReportView["category"],
    reason: String(r.reason),
    status: String(r.status) as PetitionReportView["status"],
    reviewedByUserId: r.reviewed_by_user_id ? String(r.reviewed_by_user_id) : null,
    reviewNote: r.review_note ? String(r.review_note) : null,
    createdAt: String(r.created_at),
    decidedAt: r.decided_at ? String(r.decided_at) : null,
  };
}

export async function createPetitionReport(
  petitionId: string,
  reporter: { userId: string; role: string } | null,
  input: { category: PetitionReportView["category"]; reason: string },
): Promise<PetitionReportView> {
  await ensureGovernanceSchemaReady();
  // Safeguarding/reporting stays available even during emergency stop
  const petition = await getPetitionBySlugOrId(petitionId, reporter);
  const id = makeId("prpt");
  await db.execute({
    sql: `INSERT INTO clarion_petition_reports (id, petition_id, reporter_user_id, category, reason, status)
          VALUES (?, ?, ?, ?, ?, 'pending')`,
    args: [id, petition.id, reporter?.userId ?? null, input.category, input.reason.trim().slice(0, 600)],
  });
  await addPetitionAudit({
    petitionId: petition.id,
    actorUserId: reporter?.userId ?? null,
    actorRole: reporter?.role ?? "public",
    action: "petition_reported",
    targetType: "report",
    targetId: id,
    purpose: input.category,
  });
  const res = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title FROM clarion_petition_reports r
          JOIN clarion_petitions p ON p.id = r.petition_id WHERE r.id = ? LIMIT 1`,
    args: [id],
  });
  return mapReportRow(res.rows[0] as Record<string, unknown>);
}

export async function listAdminReports(status?: string): Promise<PetitionReportView[]> {
  if (!(await isGovernanceSchemaReady())) return [];
  const where = status ? "WHERE r.status = ?" : "";
  const args = status ? [status] : [];
  const res = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title FROM clarion_petition_reports r
          JOIN clarion_petitions p ON p.id = r.petition_id
          ${where} ORDER BY r.created_at DESC LIMIT 100`,
    args,
  });
  return res.rows.map((r) => mapReportRow(r as Record<string, unknown>));
}

export async function decidePetitionReport(
  reportId: string,
  adminUserId: string,
  input: { status: "reviewed" | "dismissed" | "action_taken"; note: string },
): Promise<PetitionReportView> {
  await ensureGovernanceSchemaReady();
  const res = await db.execute({ sql: "SELECT * FROM clarion_petition_reports WHERE id = ? LIMIT 1", args: [reportId] });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new PetitionError("not_found", "Report not found.", 404);

  await db.execute({
    sql: "UPDATE clarion_petition_reports SET status = ?, reviewed_by_user_id = ?, review_note = ?, decided_at = datetime('now') WHERE id = ?",
    args: [input.status, adminUserId, input.note.trim().slice(0, 400), reportId],
  });
  await addPetitionAudit({
    petitionId: String(row.petition_id),
    actorUserId: adminUserId,
    actorRole: "admin",
    action: `report_${input.status}`,
    targetType: "report",
    targetId: reportId,
    purpose: input.note.trim().slice(0, 300),
  });
  const updated = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title FROM clarion_petition_reports r
          JOIN clarion_petitions p ON p.id = r.petition_id WHERE r.id = ? LIMIT 1`,
    args: [reportId],
  });
  return mapReportRow(updated.rows[0] as Record<string, unknown>);
}

// ── Admin Evidence Queue ────────────────────────────────────────────────────

export async function listAdminEvidence(
  status?: string,
): Promise<(PetitionEvidenceView & { petitionTitle: string })[]> {
  const where = status ? "WHERE e.moderation_status = ?" : "";
  const args = status ? [status] : [];
  const res = await db.execute({
    sql: `SELECT e.*, p.title AS petition_title
          FROM clarion_petition_evidence e
          JOIN clarion_petitions p ON p.id = e.petition_id
          ${where}
          ORDER BY e.created_at DESC LIMIT 100`,
    args,
  });
  return res.rows.map((e) => ({
    id: String(e.id),
    petitionId: String(e.petition_id),
    petitionTitle: String(e.petition_title),
    title: String(e.title),
    description: e.description ? String(e.description) : null,
    kind: String(e.kind) as "photo" | "document",
    publicUrl: e.public_url ? String(e.public_url) : null,
    privacyReviewed: Number(e.privacy_reviewed) === 1,
    moderationStatus: String(e.moderation_status) as PetitionEvidenceView["moderationStatus"],
    moderationNote: e.moderation_note ? String(e.moderation_note) : null,
    createdAt: String(e.created_at),
  }));
}

// ── Emergency Stop / Suspension Control ─────────────────────────────────────

export async function setPetitionsEmergencyStop(
  admin: { userId: string; role: string },
  input: { active: boolean; reason: string; ownerConfirmation?: string },
): Promise<{
  emergencyStopActive: boolean;
  emergencyStopReason: string | null;
  restrictedTokenEpoch: number;
  revokedExportRequests: number;
}> {
  const before = await getClarionPetitionsConfig();
  const reason = input.reason.trim().slice(0, 400);
  if (reason.length < 5) {
    throw new PetitionError("reason_required", "Provide a clear incident reason (at least 5 characters).", 400);
  }

  if (input.active) {
    const nextEpoch = before.restrictedTokenEpoch + 1;
    const { after } = await saveClarionPetitionsConfig({
      emergencyStopActive: true,
      emergencyStopReason: reason,
      emergencyStopActivatedAt: new Date().toISOString(),
      emergencyStopActivatedBy: admin.userId,
      restrictedTokenEpoch: nextEpoch,
    });

    let revokedExportRequests = 0;
    if (await isGovernanceSchemaReady()) {
      const rev = await db.execute({
        sql: `UPDATE clarion_petition_export_requests
              SET status = 'revoked', revoked_at = datetime('now'), revoked_by_user_id = ?, revocation_reason = ?
              WHERE status IN ('pending_approval', 'approved')`,
        args: [admin.userId, `Emergency stop: ${reason}`],
      });
      revokedExportRequests = Number(rev.rowsAffected ?? 0);
    }

    return {
      emergencyStopActive: after.emergencyStopActive,
      emergencyStopReason: after.emergencyStopReason,
      restrictedTokenEpoch: after.restrictedTokenEpoch,
      revokedExportRequests,
    };
  }

  // Reactivation requires explicit owner confirmation and independent approver
  if (input.ownerConfirmation !== "AUTHORIZE PETITION REACTIVATION") {
    throw new PetitionError(
      "owner_confirmation_required",
      'Reactivation requires explicit owner confirmation phrase "AUTHORIZE PETITION REACTIVATION" after incident investigation.',
      400,
    );
  }
  if (before.emergencyStopActivatedBy && before.emergencyStopActivatedBy === admin.userId) {
    throw new PetitionError(
      "independent_approver_required",
      "An independent authorized approver (different from the admin who triggered the emergency stop) must authorize reactivation.",
      403,
    );
  }

  const { after } = await saveClarionPetitionsConfig({
    emergencyStopActive: false,
    emergencyStopReason: null,
    emergencyStopActivatedAt: null,
    emergencyStopActivatedBy: null,
  });

  return {
    emergencyStopActive: after.emergencyStopActive,
    emergencyStopReason: after.emergencyStopReason,
    restrictedTokenEpoch: after.restrictedTokenEpoch,
    revokedExportRequests: 0,
  };
}
