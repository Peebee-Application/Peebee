import crypto from "node:crypto";
import {
  formatUgandaAddress,
  findUgandaAreaOption,
  matchesGeographicEligibility,
  PETITION_STATUS_LABELS,
  type AcknowledgmentProofType,
  type AuthorityConfirmationStatus,
  type BackupOrganizerStatus,
  type ClarionPetitionsConfig,
  type EligibilityMode,
  type LegalFormatProfile,
  type PetitionAuditLogEntry,
  type PetitionCounts,
  type PetitionEnvironment,
  type PetitionEvidenceView,
  type PetitionOutcomeStatus,
  type PetitionPackageView,
  type PetitionRequiredField,
  type PetitionReviewItemView,
  type PetitionStatus,
  type PetitionSubmissionView,
  type PetitionTimelineEventView,
  type PublicPetitionView,
  type RestrictedSignerRow,
  type SavedUserAddressView,
  type SignatureState,
  type SignerReceiptView,
  type StructuredUgandaAddress,
  type SubmissionChannel,
} from "@peebee/shared";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { tablesExist } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { normalizePhone } from "../lib/validation.js";
import { generatePublicPetitionPdf, generateRestrictedRegisterPdf } from "./pdf.js";
import { getClarionPetitionsConfig } from "./settings.js";
import {
  assertNotEmergencyStopped,
  invalidateStaleExportRequests,
  ensureGovernanceSchemaReady,
  listPostSubmissionRequestsBySignature,
  recordPostSubmissionAuthorityRequest,
  validateApprovedExportForDownload,
} from "./governance.js";

export const LIVE_PETITION_OPERATIONS_APPROVED = false; // Explicit release review required; this draft must not collect real signatures.
export function requireLiveOperations(environment: string): void {
  if (environment === "live" && !LIVE_PETITION_OPERATIONS_APPROVED) {
    throw new PetitionError("live_operations_disabled", "Private draft preparation only. Publishing, signing, inviting backup organizers and submission require authority acceptance and privacy release review.", 403);
  }
}

export class PetitionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 503 = 400,
  ) {
    super(message);
  }
}

const REQUIRED_TABLES = [
  "clarion_petitions",
  "clarion_petition_versions",
  "clarion_petition_evidence",
  "clarion_petition_signatures",
  "clarion_petition_signature_amendments",
  "clarion_petition_reviews",
  "clarion_petition_packages",
  "clarion_petition_submissions",
  "clarion_petition_timeline",
  "clarion_petition_audit_log",
  "clarion_user_addresses",
  "clarion_petition_notices",
  "clarion_petition_retention",
] as const;

export async function isPetitionsSchemaReady(): Promise<boolean> {
  return tablesExist(REQUIRED_TABLES);
}

async function enforceEnvironment(environment: PetitionEnvironment): Promise<void> {
 const config=await getClarionPetitionsConfig(), platform=await getPlatformEnvironment();
 if(environment==="practice"&&(!config.practiceEnabled||platform!=="sandbox")) throw new PetitionError("practice_unavailable","Fictional petitions require sandbox.",403);
 if(environment==="live"&&(!config.liveEnabled||platform!=="live")) throw new PetitionError("live_petitions_disabled","Live petitions have not been enabled.",403);
}
async function ensureSchemaReady(): Promise<void> {
  if (!(await isPetitionsSchemaReady())) {
    throw new PetitionError(
      "schema_not_ready",
      "Clarion Petitions database migration (0246_clarion_petitions.sql) has not been applied yet.",
      503,
    );
  }
}

function keyedFingerprint(value:string):string { return crypto.createHmac("sha256",hmacSecret()).update(value).digest("hex"); }

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function hmacSecret(): string {
  if (!process.env.JWT_SECRET) throw new PetitionError("secret_unavailable","Petition security configuration unavailable.",503);
  return process.env.JWT_SECRET;
}

export function signDownloadToken(payload: {
  packageId: string;
  packageKind: "public_summary" | "restricted_register";
  actorId: string;
  exportRequestId?: string;
  tokenEpoch?: number;
  exp: number;
}): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", hmacSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyDownloadToken(token: string): {
  packageId: string;
  packageKind: "public_summary" | "restricted_register";
  actorId: string;
  exportRequestId?: string;
  tokenEpoch?: number;
  exp: number;
} | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = crypto.createHmac("sha256", hmacSecret()).update(body).digest("base64url");
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      packageId: string;
      packageKind: "public_summary" | "restricted_register";
      actorId: string;
      exportRequestId?: string;
      tokenEpoch?: number;
      exp: number;
    };
    if (!parsed.packageId || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function makeSlug(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString("hex");
  return `${base || "petition"}-${suffix}`;
}

function makeSignerRef(): string {
  return `CLR-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

function makeReceiptCode(): string {
  return crypto.randomBytes(6).toString("hex").toUpperCase();
}

function receiptForAttempt(signatureId:string,idempotencyKey:string):string {
 return crypto.createHmac("sha256",hmacSecret()).update(`receipt:${signatureId}:${idempotencyKey}`).digest("hex").slice(0,32).toUpperCase();
}
function maskPhone(phone: string): string {
  const clean = phone.trim();
  if (clean.length <= 6) return "******";
  return `${clean.slice(0, 4)}****${clean.slice(-3)}`;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildDataDisclosureNotice(opts: {
  authorityName: string | null;
  authorityOffice: string | null;
  requiredFields: PetitionRequiredField[];
  retentionDays: number;
  environment: PetitionEnvironment;
}): string {
  const target = opts.authorityName
    ? `${opts.authorityName}${opts.authorityOffice ? ` (${opts.authorityOffice})` : ""}`
    : "the confirmed receiving authority (not yet finalized — personal data will NOT be transferred until confirmed and re-consented)";
  const fieldsLabel = opts.requiredFields.join(", ");
  const practicePrefix =
    opts.environment === "practice"
      ? "[PRACTICE MODE — SYNTHETIC DATA ONLY, NEVER SENT TO ANY AUTHORITY] "
      : "";
  return `${practicePrefix}Only the required fields (${fieldsLabel}) and your recorded digital assent timestamp will be attached to the restricted petition register for ${target}. Your private address and phone number are never shown publicly. Configured retention target: ${opts.retentionDays} days after closure, subject to verified retention and legal requirements before live activation.`;
}

function computeVersionHash(v: {
  title: string;
  summary: string;
  requestedAction: string;
  authorityName: string | null;
  authorityOffice: string | null;
  eligibilityAreaCode: string | null;
  requiredFields: string[];
  dataDisclosureNotice: string;
}): string {
  return sha256Hex(
    JSON.stringify({
      title: v.title,
      summary: v.summary,
      requestedAction: v.requestedAction,
      authorityName: v.authorityName,
      authorityOffice: v.authorityOffice,
      eligibilityAreaCode: v.eligibilityAreaCode,
      requiredFields: [...v.requiredFields].sort(),
      dataDisclosureNotice: v.dataDisclosureNotice,
    }),
  );
}

function resolveLegalFormatProfile(config: ClarionPetitionsConfig, profileId: string): LegalFormatProfile {
  return (
    config.legalFormatProfiles.find((p) => p.id === profileId) ??
    config.legalFormatProfiles[0] ?? {
      id: "ug-local-council-unconfirmed",
      name: "Uganda Local Council / Municipal Petition (Unconfirmed)",
      referenceUrl: "https://www.parliament.go.ug/sites/default/files/RULES_OF_PROCEDURE_MAY_2025.pdf#page=193",
      confirmationStatus: "unconfirmed",
      requiresRequestedActionOnSheets: true,
      requiresAddressPerSigner: true,
      acceptsDigitalAssent: false,
      disclaimer:
        "Format unconfirmed: electronic assent is NOT formally accepted by any government authority until confirmed.",
    }
  );
}

async function addTimelineEvent(opts: {
  petitionId: string;
  eventType: string;
  visibility?: "public" | "organizer" | "admin";
  title: string;
  body: string;
  actorRole: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await db.execute({
    sql: `INSERT INTO clarion_petition_timeline (id, petition_id, event_type, visibility, title, body, actor_role, metadata_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      makeId("ptl"),
      opts.petitionId,
      opts.eventType,
      opts.visibility ?? "public",
      opts.title,
      opts.body,
      opts.actorRole,
      JSON.stringify(opts.metadata ?? {}),
    ],
  });
}

export async function addPetitionAudit(opts: {
  petitionId: string;
  actorUserId?: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  purpose?: string | null;
  ipHash?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  await db.execute({
    sql: `INSERT INTO clarion_petition_audit_log (id, petition_id, actor_user_id, actor_role, action, target_type, target_id, purpose, ip_hash, details_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      makeId("pal"),
      opts.petitionId,
      opts.actorUserId ?? null,
      opts.actorRole,
      opts.action,
      opts.targetType,
      opts.targetId ?? null,
      opts.purpose ?? null,
      opts.ipHash ?? null,
      JSON.stringify(opts.details ?? {}),
    ],
  });
}

async function queuePetitionNotice(petitionId:string,eventKey:string,userId:string|null|undefined,title:string,body:string):Promise<void>{
  if(!userId) return;
  await db.execute({sql:`INSERT OR IGNORE INTO clarion_petition_notices(id,petition_id,user_id,environment,kind,title,body)
      SELECT ?,id,?,environment,?,?,? FROM clarion_petitions WHERE id=?`,args:[sha256Hex(petitionId+":"+eventKey+":"+userId),userId,eventKey,title,body,petitionId]});
}
export async function listPetitionNotices(userId:string){
  await ensureSchemaReady();
  const env=await getPlatformEnvironment()==="sandbox"?"practice":"live";
  const r=await db.execute({sql:"SELECT n.id,n.petition_id,n.kind,n.title,n.body,n.created_at,n.read_at,p.slug FROM clarion_petition_notices n JOIN clarion_petitions p ON p.id=n.petition_id WHERE n.user_id=? AND n.environment=? ORDER BY n.created_at DESC LIMIT 100",args:[userId,env]});
  return r.rows.map(x=>({id:String(x.id),petitionId:String(x.petition_id),slug:String(x.slug),kind:String(x.kind),title:String(x.title),body:String(x.body),createdAt:String(x.created_at),readAt:x.read_at?String(x.read_at):null}));
}
export async function markPetitionNoticeRead(userId:string,id:string){
  await ensureSchemaReady();
  const env=await getPlatformEnvironment()==="sandbox"?"practice":"live";
  const r=await db.execute({sql:"UPDATE clarion_petition_notices SET read_at=COALESCE(read_at,datetime('now')) WHERE id=? AND user_id=? AND environment=?",args:[id,userId,env]});
  if(!r.rowsAffected) throw new PetitionError("not_found","Notice not found.",404);
}
async function queueOrganizerNotices(petitionId:string,key:string,title:string,body:string){
 const r=await db.execute({sql:"SELECT organizer_user_id,backup_organizer_user_id,backup_organizer_status FROM clarion_petitions WHERE id=?",args:[petitionId]}),row=r.rows[0];
 if(!row) return;
 await queuePetitionNotice(petitionId,key,String(row.organizer_user_id),title,body);
 if(row.backup_organizer_status==="accepted"&&row.backup_organizer_user_id) await queuePetitionNotice(petitionId,key,String(row.backup_organizer_user_id),title,body);
}
const TERMINAL_RETENTION_STATES=["resolved","partly_resolved","declined","not_submitted","redirected"];
async function scheduleRetention(petitionId:string){
 const r=await db.execute({sql:"SELECT status,policy_version_snapshot_json FROM clarion_petitions WHERE id=?",args:[petitionId]}),row=r.rows[0];
 if(!row||!TERMINAL_RETENTION_STATES.includes(String(row.status))) return;
 const policy=safeJsonParse<{retentionDays?:number}>(row.policy_version_snapshot_json,{});
 const days=Number(policy.retentionDays);
 // No guessed retroactive deletion deadline. Original consent policy must specify a duration.
 if(!Number.isInteger(days)||days<30||days>1825) return;
 await db.execute({sql:"INSERT OR IGNORE INTO clarion_petition_retention(petition_id,closed_at,due_at) VALUES(?,datetime('now'),datetime('now',?))",args:[petitionId,`+${days} days`]});
}
async function assertRegisterRetained(petitionId:string){
 const r=await db.execute({sql:"SELECT purged_at FROM clarion_petition_retention WHERE petition_id=?",args:[petitionId]});
 if(r.rows[0]?.purged_at) throw new PetitionError("register_retention_expired","Private signer records have been disposed of under the retention policy.",409);
}
export async function listPetitionRetention(){
 await ensureSchemaReady();
 const r=await db.execute({sql:`SELECT r.petition_id,r.closed_at,r.due_at,r.hold_reason,r.purged_at,p.title,p.environment,p.status FROM clarion_petition_retention r JOIN clarion_petitions p ON p.id=r.petition_id ORDER BY r.due_at LIMIT 100`,args:[]});
 return r.rows.map(x=>({petitionId:String(x.petition_id),title:String(x.title),environment:String(x.environment),status:String(x.status),closedAt:String(x.closed_at),dueAt:String(x.due_at),holdReason:x.hold_reason?String(x.hold_reason):null,purgedAt:x.purged_at?String(x.purged_at):null}));
}
export async function setPetitionRetentionHold(petitionId:string,adminId:string,holdReason:string|null){
 await ensureSchemaReady();
 const r=await db.execute({sql:"UPDATE clarion_petition_retention SET hold_reason=? WHERE petition_id=? AND purged_at IS NULL",args:[holdReason,petitionId]});
 if(!r.rowsAffected)throw new PetitionError("not_found","Active retention case not found.",404);
 await addPetitionAudit({petitionId,actorUserId:adminId,actorRole:"admin",action:holdReason?"retention_hold":"retention_hold_released",targetType:"retention",targetId:petitionId,purpose:holdReason?"Legal/operational retention hold applied":"Retention hold released"});
}
export async function purgeDuePetitionRegister(petitionId:string,adminId:string){
 await ensureSchemaReady();
 const r=await db.execute({sql:`SELECT r.*,p.status,p.environment FROM clarion_petition_retention r JOIN clarion_petitions p ON p.id=r.petition_id WHERE r.petition_id=? AND r.purged_at IS NULL AND r.hold_reason IS NULL AND r.due_at<=datetime('now')`,args:[petitionId]});
 const row=r.rows[0];
 if(!row||!TERMINAL_RETENTION_STATES.includes(String(row.status)))throw new PetitionError("retention_not_due","Retention is not due, is on hold, or the case is not terminal.",409);
 // Until an authority-specific retention procedure is verified, no live-record purge can execute.
 if(row.environment!=="practice") throw new PetitionError("live_retention_review_required","Live disposal requires approved authority-specific retention procedures.",403);
 const counts=await computePetitionCounts(petitionId);
 await executeBatch([
 {sql:"UPDATE clarion_petition_retention SET counts_json=?,purged_at=datetime('now'),purged_by_user_id=? WHERE petition_id=? AND purged_at IS NULL AND hold_reason IS NULL AND due_at<=datetime('now')",args:[JSON.stringify(counts),adminId,petitionId]},
 requireChangedRow,
 {sql:"DELETE FROM clarion_petition_signature_amendments WHERE petition_id=?",args:[petitionId]},
 {sql:"DELETE FROM clarion_petition_reviews WHERE petition_id=? AND signature_id IS NOT NULL",args:[petitionId]},
 {sql:"DELETE FROM clarion_petition_signatures WHERE petition_id=?",args:[petitionId]},
 // Keep package identifiers, counts, and hashes proving historical handover;
 // discard the entire personal snapshot so no stale signed link can reconstruct it.
 {sql:"UPDATE clarion_petition_packages SET manifest_json='{}' WHERE petition_id=? AND package_kind='restricted_register'",args:[petitionId]},
 {sql:"UPDATE clarion_petition_audit_log SET ip_hash=NULL,details_json='{}',purpose='Retention disposal: restricted detail removed' WHERE petition_id=? AND target_type IN ('signature','register','package','review')",args:[petitionId]},
 ]);
 await addPetitionAudit({petitionId,actorUserId:adminId,actorRole:"admin",action:"retention_disposed",targetType:"retention",targetId:petitionId,purpose:"Synthetic private register disposed; historical counts retained."});
 return counts;
}
async function computePetitionCounts(petitionId: string): Promise<PetitionCounts> {
  const archived=await db.execute({sql:"SELECT counts_json FROM clarion_petition_retention WHERE petition_id=? AND purged_at IS NOT NULL",args:[petitionId]});
  if(archived.rows[0]?.counts_json) return safeJsonParse<PetitionCounts>(archived.rows[0].counts_json, {} as PetitionCounts);
  const res = await db.execute({
    sql: `SELECT
            SUM(CASE WHEN signature_state = 'eligible' THEN 1 ELSE 0 END) AS eligible,
            SUM(CASE WHEN signature_state = 'pending_review' THEN 1 ELSE 0 END) AS pending_review,
            SUM(CASE WHEN signature_state = 'ineligible' THEN 1 ELSE 0 END) AS ineligible,
            SUM(CASE WHEN signature_state = 'withdrawn' THEN 1 ELSE 0 END) AS withdrawn,
            SUM(CASE WHEN signature_state = 'superseded_reconsent_required' THEN 1 ELSE 0 END) AS reconsent_required,
            SUM(CASE WHEN signature_state = 'eligible' AND phone_status = 'phone_confirmed' THEN 1 ELSE 0 END) AS phone_confirmed,
            SUM(CASE WHEN signature_state = 'eligible' AND phone_status = 'assisted_review' THEN 1 ELSE 0 END) AS assisted_review,
            SUM(CASE WHEN signature_state = 'eligible' AND residency_status = 'self_declared' THEN 1 ELSE 0 END) AS residency_self_declared,
            SUM(CASE WHEN signature_state = 'eligible' AND residency_status = 'independently_verified' THEN 1 ELSE 0 END) AS residency_independently_verified,
            SUM(CASE WHEN signature_state = 'eligible' AND identity_status = 'independently_verified' THEN 1 ELSE 0 END) AS identity_independently_verified
          FROM clarion_petition_signatures
          WHERE petition_id = ?`,
    args: [petitionId],
  });
  const row = res.rows[0] ?? {};
  return {
    eligible: Number(row.eligible ?? 0),
    pendingReview: Number(row.pending_review ?? 0),
    ineligible: Number(row.ineligible ?? 0),
    withdrawn: Number(row.withdrawn ?? 0),
    reconsentRequired: Number(row.reconsent_required ?? 0),
    phoneConfirmed: Number(row.phone_confirmed ?? 0),
    assistedReview: Number(row.assisted_review ?? 0),
    residencySelfDeclared: Number(row.residency_self_declared ?? 0),
    residencyIndependentlyVerified: Number(row.residency_independently_verified ?? 0),
    identityIndependentlyVerified: Number(row.identity_independently_verified ?? 0),
  };
}

async function recomputePetitionTargetStatus(petitionId: string): Promise<void> {
  const pRes = await db.execute({
    sql: "SELECT status, target_signatures FROM clarion_petitions WHERE id = ?",
    args: [petitionId],
  });
  const row = pRes.rows[0];
  if (!row) return;
  const status = String(row.status) as PetitionStatus;
  const target = row.target_signatures != null ? Number(row.target_signatures) : null;
  if (!target || target <= 0) return;

  const counts = await computePetitionCounts(petitionId);
  if (status === "collecting" && counts.eligible >= target) {
    await db.execute({
      sql: "UPDATE clarion_petitions SET status = 'target_reached', updated_at = datetime('now') WHERE id = ?",
      args: [petitionId],
    });
    await addTimelineEvent({
      petitionId,
      eventType: "target_reached",
      title: "Signature target reached (not yet submitted)",
      body: `Eligible signatures reached ${counts.eligible} of ${target}. Reaching target does NOT submit the petition; the organizer must prepare the package and confirm submission.`,
      actorRole: "system",
    });
    await queueOrganizerNotices(petitionId,"target_reached","Petition target reached","Review the submission package and confirm handover. Nothing was submitted automatically.");
  } else if (status === "target_reached" && counts.eligible < target) {
    await db.execute({
      sql: "UPDATE clarion_petitions SET status = 'collecting', updated_at = datetime('now') WHERE id = ?",
      args: [petitionId],
    });
  }
}

function isMissedHandover(row: Record<string, unknown>, graceHours: number): boolean {
  const status = String(row.status);
  if (!["target_reached", "closed", "ready"].includes(status)) return false;
  const planned = row.planned_submission_at ? String(row.planned_submission_at) : null;
  if (!planned) return false;
  const plannedMs = Date.parse(planned);
  if (Number.isNaN(plannedMs)) return false;
  return Date.now() > plannedMs + graceHours * 3600 * 1000;
}

async function hydratePetitionView(
  row: Record<string, unknown>,
  config: ClarionPetitionsConfig,
  viewer?: { userId: string; role: string } | null,
): Promise<PublicPetitionView> {
  const id = String(row.id);
  const [counts, verRes, evRes, tlRes, subRes] = await Promise.all([
    computePetitionCounts(id),
    db.execute({
      sql: "SELECT * FROM clarion_petition_versions WHERE petition_id = ? ORDER BY version_number DESC",
      args: [id],
    }),
    db.execute({
      sql: "SELECT * FROM clarion_petition_evidence WHERE petition_id = ? ORDER BY created_at DESC",
      args: [id],
    }),
    db.execute({
      sql: "SELECT * FROM clarion_petition_timeline WHERE petition_id = ? ORDER BY created_at DESC LIMIT 40",
      args: [id],
    }),
    db.execute({
      sql: "SELECT * FROM clarion_petition_submissions WHERE petition_id = ? ORDER BY created_at DESC",
      args: [id],
    }),
  ]);

  const isOrganizer = Boolean(viewer && viewer.userId === String(row.organizer_user_id));
  const isAdmin = Boolean(viewer && viewer.role === "admin");
  const isBackup = Boolean(
    viewer && row.backup_organizer_user_id && viewer.userId === String(row.backup_organizer_user_id),
  );
  const backupAccepted = String(row.backup_organizer_status) === "accepted";
  const backupRegisterApproved = Number(row.backup_register_approved ?? 0) === 1;
  const viewerCanManage = isOrganizer || isAdmin || (isBackup && backupAccepted);
  const viewerHasRegisterAccess = (row.environment !== "live" || LIVE_PETITION_OPERATIONS_APPROVED) && (isOrganizer || isAdmin || (isBackup && backupAccepted && backupRegisterApproved));

  const versions = verRes.rows.map((v) => ({
    id: String(v.id),
    petitionId: id,
    versionNumber: Number(v.version_number),
    title: String(v.title),
    summary: String(v.summary),
    requestedAction: String(v.requested_action),
    authorityName: v.authority_name ? String(v.authority_name) : null,
    authorityOffice: v.authority_office ? String(v.authority_office) : null,
    authorityStatus: String(v.authority_status) as AuthorityConfirmationStatus,
    eligibilityAreaCode: v.eligibility_area_code ? String(v.eligibility_area_code) : null,
    eligibilityAreaLabel: v.eligibility_area_label ? String(v.eligibility_area_label) : null,
    requiredFields: safeJsonParse<PetitionRequiredField[]>(v.required_fields_json, ["legal_name", "district", "phone"]),
    dataDisclosureNotice: String(v.data_disclosure_notice),
    contentHash: String(v.content_hash),
    changeReason: v.change_reason ? String(v.change_reason) : null,
    requiresReconsent: Number(v.requires_reconsent) === 1,
    createdAt: String(v.created_at),
  }));

  const currentVer = versions.find((v) => v.id === String(row.current_version_id)) ?? versions[0];

  // Public viewers only see privacy-reviewed & approved evidence.
  const evidence: PetitionEvidenceView[] = evRes.rows
    .filter((e) => viewerCanManage || (Number(e.privacy_reviewed) === 1 && String(e.moderation_status) === "approved"))
    .map((e) => ({
      id: String(e.id),
      petitionId: id,
      title: String(e.title),
      description: e.description ? String(e.description) : null,
      kind: String(e.kind) as "photo" | "document",
      publicUrl: e.public_url ? String(e.public_url) : null,
      privacyReviewed: Number(e.privacy_reviewed) === 1,
      moderationStatus: String(e.moderation_status) as PetitionEvidenceView["moderationStatus"],
      moderationNote: e.moderation_note ? String(e.moderation_note) : null,
      createdAt: String(e.created_at),
    }));

  const timeline: PetitionTimelineEventView[] = tlRes.rows
    .filter((t) => {
      const vis = String(t.visibility);
      if (vis === "public") return true;
      if (vis === "organizer") return viewerCanManage;
      return isAdmin;
    })
    .map((t) => ({
      id: String(t.id),
      petitionId: id,
      eventType: String(t.event_type),
      visibility: String(t.visibility) as PetitionTimelineEventView["visibility"],
      title: String(t.title),
      body: String(t.body),
      actorRole: String(t.actor_role),
      createdAt: String(t.created_at),
    }));

  const submissions: PetitionSubmissionView[] = subRes.rows.map((s) => ({
    id: String(s.id),
    petitionId: id,
    packageId: String(s.package_id),
    versionId: String(s.version_id),
    recipientAuthorityName: String(s.recipient_authority_name),
    recipientOffice: s.recipient_office ? String(s.recipient_office) : null,
    channel: String(s.channel) as SubmissionChannel,
    submittedAt: String(s.submitted_at),
    provenanceNote: viewerHasRegisterAccess && s.provenance_note ? String(s.provenance_note) : null,
    acknowledgmentStatus: String(s.acknowledgment_status) as PetitionSubmissionView["acknowledgmentStatus"],
    acknowledgmentProofType: s.acknowledgment_proof_type
      ? (String(s.acknowledgment_proof_type) as AcknowledgmentProofType)
      : null,
    acknowledgmentReference: viewerHasRegisterAccess && s.acknowledgment_reference ? String(s.acknowledgment_reference) : null,
    acknowledgmentNote: viewerHasRegisterAccess && s.acknowledgment_note ? String(s.acknowledgment_note) : null,
    acknowledgedAt: s.acknowledged_at ? String(s.acknowledged_at) : null,
    redirectedToAuthority: s.redirected_to_authority ? String(s.redirected_to_authority) : null,
    redirectedToOffice: s.redirected_to_office ? String(s.redirected_to_office) : null,
    redirectionRequiresReconsent: Number(s.redirection_requires_reconsent) === 1,
    redirectionReconsentCompleted: Number(s.redirection_reconsent_completed) === 1,
    responseSummary: s.response_summary ? String(s.response_summary) : null,
    outcomeStatus: s.outcome_status ? (String(s.outcome_status) as PetitionOutcomeStatus) : null,
    followUpAt: s.follow_up_at ? String(s.follow_up_at) : null,
  }));

  const status = String(row.status) as PetitionStatus;
  const eligibilityMode = String(row.eligibility_mode) as EligibilityMode;
  const eligibilityAreaLabel = row.eligibility_area_label ? String(row.eligibility_area_label) : null;
  const requiredFields = safeJsonParse<PetitionRequiredField[]>(row.required_fields_json, [
    "legal_name",
    "district",
    "municipality",
    "ward",
    "village",
    "landmark",
    "phone",
  ]);
  const legalFormatProfile = resolveLegalFormatProfile(config, String(row.legal_format_profile_id));

  return {
    id,
    slug: String(row.slug),
    environment: String(row.environment) as PetitionEnvironment,
    status,
    statusLabel: PETITION_STATUS_LABELS[status] ?? status,
    category: String(row.category),
    title: String(row.title),
    summary: String(row.summary),
    requestedAction: String(row.requested_action),
    authorityId: row.authority_id ? String(row.authority_id) : null,
    authorityName: row.authority_name ? String(row.authority_name) : null,
    authorityOffice: row.authority_office ? String(row.authority_office) : null,
    authorityStatus: String(row.authority_status) as AuthorityConfirmationStatus,
    affectedAreaCode: row.affected_area_code ? String(row.affected_area_code) : null,
    affectedAreaLabel: String(row.affected_area_label),
    eligibilityMode,
    eligibilityAreaCode: row.eligibility_area_code ? String(row.eligibility_area_code) : null,
    eligibilityAreaLabel,
    eligibilityDescription:
      eligibilityMode === "area_restricted" && eligibilityAreaLabel
        ? `Restricted to residents of ${eligibilityAreaLabel}. Structured Ugandan local address (district, municipality/division, ward, village or landmark) accepted — no numbered street address or GPS required.`
        : "Open to eligible Uganda residents with a structured local address and phone control verification.",
    requiredFields,
    legalFormatProfile,
    targetSignatures: row.target_signatures != null ? Number(row.target_signatures) : null,
    deadlineAt: row.deadline_at ? String(row.deadline_at) : null,
    plannedSubmissionAt: row.planned_submission_at ? String(row.planned_submission_at) : null,
    missedHandover: isMissedHandover(row, config.backupReminderGraceHours),
    organizerDisplayName: String(row.organizer_display_name),
    backupOrganizerName: row.backup_organizer_name ? String(row.backup_organizer_name) : null,
    backupOrganizerStatus: String(row.backup_organizer_status) as BackupOrganizerStatus,
    currentVersionNumber: Number(row.current_version_number),
    currentVersionId: String(row.current_version_id),
    currentVersionHash: currentVer?.contentHash ?? "",
    dataDisclosureNotice:
      currentVer?.dataDisclosureNotice ??
      buildDataDisclosureNotice({
        authorityName: row.authority_name ? String(row.authority_name) : null,
        authorityOffice: row.authority_office ? String(row.authority_office) : null,
        requiredFields,
        retentionDays: config.retentionDays,
        environment: String(row.environment) as PetitionEnvironment,
      }),
    coverUrl: String(row.cover_url || "/clarion/streetlights.webp"),
    outcomeSummary: row.outcome_summary ? String(row.outcome_summary) : null,
    followUpAt: row.follow_up_at ? String(row.follow_up_at) : null,
    counts,
    evidence,
    timeline,
    submissions,
    versions,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    viewerCanManage,
    viewerIsBackup: isBackup,
    viewerHasRegisterAccess,
  };
}

// ── Practice Pilot Seeder (Streetlights for Nakiwogo) ───────────────────────

export const PRACTICE_PILOT_SLUG = "streetlights-for-nakiwogo";

export async function ensurePracticePilotPetition(): Promise<void> {
  if (!(await isPetitionsSchemaReady())) return;
  await enforceEnvironment("practice");
  const existing = await db.execute({
    sql: "SELECT id FROM clarion_petitions WHERE slug = ?",
    args: [PRACTICE_PILOT_SLUG],
  });
  if (existing.rows.length > 0) return;

  const config = await getClarionPetitionsConfig();
  const petitionId = "pet_nakiwogo_practice";
  const versionId = "pver_nakiwogo_v1";
  const requiredFields: PetitionRequiredField[] = [
    "legal_name",
    "district",
    "municipality",
    "ward",
    "village",
    "landmark",
    "phone",
  ];
  const authorityName = "Entebbe Municipal Council (Example Practice Authority)";
  const authorityOffice = "Office of the Town Clerk / Works & Infrastructure Committee";
  const title = "Streetlights for Nakiwogo Road";
  const summary =
    "Residents walking between the Nakiwogo boda stage, the market corner and the ferry landing face dark stretches after 7 p.m. Repairing existing poles and installing solar LED streetlights will make evening commutes safer for families, traders and boda riders. (Fictional Practice pilot — synthetic data only.)";
  const requestedAction =
    "Inspect and repair the 14 non-functioning streetlight poles along Nakiwogo Road from the boda stage to the landing site, and install 8 additional solar LED streetlights at the market junction and school footpath.";
  const disclosure = buildDataDisclosureNotice({
    authorityName,
    authorityOffice,
    requiredFields,
    retentionDays: config.retentionDays,
    environment: "practice",
  });
  const contentHash = computeVersionHash({
    title,
    summary,
    requestedAction,
    authorityName,
    authorityOffice,
    eligibilityAreaCode: "UG-WKS-ENT",
    requiredFields,
    dataDisclosureNotice: disclosure,
  });

  await db.execute({
    sql: `INSERT OR IGNORE INTO clarion_petitions (
            id, slug, environment, status, organizer_user_id, organizer_display_name,
            backup_organizer_user_id, backup_organizer_name, backup_organizer_status, backup_register_approved,
            category, title, summary, requested_action,
            authority_id, authority_name, authority_office, authority_status,
            affected_area_code, affected_area_label,
            eligibility_mode, eligibility_area_code, eligibility_area_label,
            required_fields_json, legal_format_profile_id,
            target_signatures, deadline_at, planned_submission_at,
            current_version_id, current_version_number, policy_version_snapshot_json, cover_url
          ) VALUES (?, ?, 'practice', 'collecting', 'practice_org_nakiwogo', 'Grace Atim (Practice Organizer)',
            'practice_backup_nakiwogo', 'Moses Okello (Practice Backup)', 'accepted', 0,
            'Safety & Streetlights', ?, ?, ?,
            'auth-entebbe-works-practice', ?, ?, 'unconfirmed',
            'UG-WKS-ENT', 'Nakiwogo, Entebbe Municipality',
            'area_restricted', 'UG-WKS-ENT', 'Entebbe Municipality, Wakiso',
            ?, 'ug-local-council-unconfirmed',
            25, '2027-02-28T17:00:00Z', '2027-03-05T10:00:00Z',
            ?, 1, ?, '/clarion/streetlights.webp')`,
    args: [
      petitionId,
      PRACTICE_PILOT_SLUG,
      title,
      summary,
      requestedAction,
      authorityName,
      authorityOffice,
      JSON.stringify(requiredFields),
      versionId,
      JSON.stringify({ retentionDays: config.retentionDays, pilot: true }),
    ],
  });

  await db.execute({
    sql: `INSERT OR IGNORE INTO clarion_petition_versions (
            id, petition_id, version_number, title, summary, requested_action,
            authority_name, authority_office, authority_status,
            eligibility_area_code, eligibility_area_label, required_fields_json,
            data_disclosure_notice, content_hash, change_reason, requires_reconsent, created_by_user_id
          ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, 'unconfirmed', 'UG-WKS-ENT', 'Entebbe Municipality, Wakiso', ?, ?, ?, 'Initial Practice pilot publication', 0, 'practice_org_nakiwogo')`,
    args: [
      versionId,
      petitionId,
      title,
      summary,
      requestedAction,
      authorityName,
      authorityOffice,
      JSON.stringify(requiredFields),
      disclosure,
      contentHash,
    ],
  });

  await db.execute({
    sql: `INSERT OR IGNORE INTO clarion_petition_evidence (
            id, petition_id, uploaded_by_user_id, title, description, kind, public_url, privacy_reviewed, moderation_status, moderation_note
          ) VALUES (
            'pev_nakiwogo_1', ?, 'practice_org_nakiwogo',
            'Unlit stretch near Nakiwogo boda stage (Practice sample photo)',
            'Sample photograph showing dark poles along Nakiwogo Road. Reviewed to confirm no faces, number plates or private addresses appear.',
            'photo', '/clarion/update-streetlights.webp', 1, 'approved', 'Synthetic practice photo approved.'
          )`,
    args: [petitionId],
  });

  // Synthetic Entebbe residents (including informal addresses without street numbers & one shared-phone pending review)
  const syntheticSigners = [
    {
      id: "psig_syn_1",
      ref: "CLR-NAK-0001",
      name: "Betty Nalwoga (Synthetic)",
      mCode: "UG-WKS-ENT-DIVB",
      mName: "Entebbe Division B",
      ward: "Nakiwogo",
      village: "Nakiwogo Central",
      landmark: "Opposite Nakiwogo market borehole",
      phone: "+256700910001",
      phoneStatus: "phone_confirmed",
      residencyStatus: "self_declared",
      state: "eligible",
      dup: 0,
      assisted: 0,
    },
    {
      id: "psig_syn_2",
      ref: "CLR-NAK-0002",
      name: "Peter Kato (Synthetic)",
      mCode: "UG-WKS-ENT-DIVB",
      mName: "Entebbe Division B",
      ward: "Kigungu",
      village: "Kigungu Landing",
      landmark: "Near the yellow boat-repair shed",
      phone: "+256700910002",
      phoneStatus: "phone_confirmed",
      residencyStatus: "self_declared",
      state: "eligible",
      dup: 0,
      assisted: 0,
    },
    {
      id: "psig_syn_3",
      ref: "CLR-NAK-0003",
      name: "Joan Akello (Synthetic)",
      mCode: "UG-WKS-ENT-DIVA",
      mName: "Entebbe Division A",
      ward: "Kitoro",
      village: "Kitoro Zone B",
      landmark: "Behind Kitoro taxi park gate",
      phone: "+256700910003",
      phoneStatus: "phone_confirmed",
      residencyStatus: "self_declared",
      state: "eligible",
      dup: 0,
      assisted: 0,
    },
    {
      id: "psig_syn_4",
      ref: "CLR-NAK-0004",
      name: "Isaac Wamala (Synthetic)",
      mCode: "UG-WKS-ENT-DIVB",
      mName: "Entebbe Division B",
      ward: "Lugonjo-Nakiwogo",
      village: "Lugonjo Cell",
      landmark: "Beside St. John primary gate (no street number)",
      phone: "+256700910001", // Shared family phone with Betty Nalwoga!
      phoneStatus: "assisted_review",
      residencyStatus: "review_pending",
      state: "pending_review",
      dup: 1,
      assisted: 1,
    },
  ];

  for (const s of syntheticSigners) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO clarion_petition_signatures (
              id, petition_id, version_id, version_number, environment, signer_ref, idempotency_key,
              is_guest, legal_name, address_district_code, address_district_name,
              address_municipality_code, address_municipality_name, address_ward, address_village, address_landmark,
              phone_e164, phone_hash, phone_status, identity_status, residency_status, signature_state,
              duplicate_flag, duplicate_reason, assisted_verification, assisted_note,
              consent_assent, consent_disclosure, consent_scope_json, consent_recipient, consent_text_hash,
              receipt_token_hash, eligible_at
            ) VALUES (?, ?, ?, 1, 'practice', ?, ?, 1, ?, 'UG-WKS', 'Wakiso', ?, ?, ?, ?, ?, ?, ?, ?, 'self_declared', ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?)`,
      args: [
        s.id,
        petitionId,
        versionId,
        s.ref,
        `seed-${s.id}`,
        s.name,
        s.mCode,
        s.mName,
        s.ward,
        s.village,
        s.landmark,
        s.phone,
        keyedFingerprint("phone:"+s.phone),
        s.phoneStatus,
        s.residencyStatus,
        s.state,
        s.dup,
        s.dup ? "Shared household phone number — routed to assisted review rather than rejected." : null,
        s.assisted,
        s.assisted ? "Household shares one phone; awaiting assisted verification review." : null,
        JSON.stringify(requiredFields),
        `${authorityName} — ${authorityOffice}`,
        contentHash,
        sha256Hex(`PRACTICE-${s.ref}`),
        s.state === "eligible" ? new Date().toISOString() : null,
      ],
    });
  }

  await db.execute({
    sql: `INSERT OR IGNORE INTO clarion_petition_reviews (id, petition_id, signature_id, kind, status, reason)
          VALUES ('prev_syn_shared', ?, 'psig_syn_4', 'shared_phone', 'pending', 'Shared household phone number with another Entebbe resident. Flagged for fair assisted review instead of automatic rejection.')`,
    args: [petitionId],
  });

  await addTimelineEvent({
    petitionId,
    eventType: "published",
    title: "Practice pilot petition published (v1)",
    body: "Published in isolated Practice mode for Entebbe Municipality residents. No real signatures, resident data, or authority contacts are used.",
    actorRole: "organizer",
  });
}

// ── Public Discovery & Detail ───────────────────────────────────────────────

export async function listPetitions(opts: {
  environment?: PetitionEnvironment;
  q?: string;
  category?: string;
  status?: PetitionStatus;
  viewer?: { userId: string; role: string } | null;
}): Promise<PublicPetitionView[]> {
  await ensureSchemaReady();
  const config = await getClarionPetitionsConfig();
  const environment=opts.environment??(await getPlatformEnvironment()==="sandbox"?"practice":"live");
  if((environment==="live"&&!config.liveEnabled)||(environment==="practice"&&(!config.practiceEnabled||await getPlatformEnvironment()!=="sandbox"))) return [];
  await enforceEnvironment(environment);
  if(environment==="practice") await ensurePracticePilotPetition();

  if (environment === "live" && !LIVE_PETITION_OPERATIONS_APPROVED) return [];
  const where: string[] = ["status != 'draft'"];
  const args: unknown[] = [];
  where.push("environment = ?");args.push(environment);
  if (opts.category) {
    where.push("category = ?");
    args.push(opts.category);
  }
  if (opts.status) {
    where.push("status = ?");
    args.push(opts.status);
  }
  if (opts.q?.trim()) {
    const like = `%${opts.q.trim().toLowerCase()}%`;
    where.push("(LOWER(title) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(affected_area_label) LIKE ? OR LOWER(requested_action) LIKE ?)");
    args.push(like, like, like, like);
  }

  const res = await db.execute({
    sql: `SELECT * FROM clarion_petitions WHERE ${where.join(" AND ")} ORDER BY updated_at DESC LIMIT 50`,
    args: args as never[],
  });

  return Promise.all(res.rows.map((r) => hydratePetitionView(r as Record<string, unknown>, config, opts.viewer)));
}

export async function listMyPetitions(viewer: { userId: string; role: string }): Promise<PublicPetitionView[]> {
  await ensureSchemaReady();
  const config = await getClarionPetitionsConfig();
  const environment=await getPlatformEnvironment()==="sandbox"?"practice":"live";
  await enforceEnvironment(environment);
  if(environment==="practice") await ensurePracticePilotPetition();
  const privateLiveDrafts = environment === "live" && !LIVE_PETITION_OPERATIONS_APPROVED;
  const res = await db.execute({
    sql: privateLiveDrafts
      ? "SELECT * FROM clarion_petitions WHERE organizer_user_id = ? AND environment = ? AND status = 'draft' ORDER BY updated_at DESC LIMIT 50"
      : `SELECT * FROM clarion_petitions WHERE (organizer_user_id = ? OR backup_organizer_user_id = ?) AND environment = ? ORDER BY updated_at DESC LIMIT 50`,
    args: privateLiveDrafts ? [viewer.userId, environment] : [viewer.userId, viewer.userId, environment],
  });
  return Promise.all(res.rows.map((r) => hydratePetitionView(r as Record<string, unknown>, config, viewer)));
}

export async function getPetitionBySlugOrId(
  slugOrId: string,
  viewer?: { userId: string; role: string } | null,
): Promise<PublicPetitionView> {
  await ensureSchemaReady();
  const config = await getClarionPetitionsConfig();
  if (slugOrId === PRACTICE_PILOT_SLUG || slugOrId === "pet_nakiwogo_practice") {
    await ensurePracticePilotPetition();
  }
  const res = await db.execute({
    sql: "SELECT * FROM clarion_petitions WHERE slug = ? OR id = ? LIMIT 1",
    args: [slugOrId, slugOrId],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new PetitionError("not_found", "Petition not found.", 404);
  await enforceEnvironment(String(row.environment) as PetitionEnvironment);

  if (row.environment === "live" && !LIVE_PETITION_OPERATIONS_APPROVED) {
    if (row.status !== "draft" || !viewer || (viewer.userId !== row.organizer_user_id && viewer.role !== "admin")) throw new PetitionError("not_found", "Petition not found.", 404);
  }
  if (String(row.status) === "draft") {
    const allowed =
      viewer &&
      (viewer.role === "admin" ||
        viewer.userId === String(row.organizer_user_id) ||
        viewer.userId === String(row.backup_organizer_user_id ?? ""));
    if (!allowed) throw new PetitionError("not_found", "Petition not found.", 404);
  }
  return hydratePetitionView(row, config, viewer);
}

// ── Opt-In Profile Structured Address ───────────────────────────────────────

export async function getUserSavedAddress(userId: string): Promise<SavedUserAddressView | null> {
  await ensureSchemaReady();
  if(await getPlatformEnvironment()!=="live") return null;
  const res = await db.execute({
    sql: "SELECT * FROM clarion_user_addresses WHERE user_id = ? LIMIT 1",
    args: [userId],
  });
  const row = res.rows[0];
  if (!row) return null;
  return {
    legalName: String(row.legal_name),
    districtCode: String(row.district_code),
    districtName: String(row.district_name),
    municipalityCode: row.municipality_code ? String(row.municipality_code) : null,
    municipalityName: row.municipality_name ? String(row.municipality_name) : null,
    ward: row.ward ? String(row.ward) : null,
    village: row.village ? String(row.village) : null,
    landmark: row.landmark ? String(row.landmark) : null,
    streetAddress: row.street_address ? String(row.street_address) : null,
    updatedAt: String(row.updated_at),
  };
}

export async function saveUserAddress(
  userId: string,
  input: StructuredUgandaAddress & { legalName: string },
): Promise<SavedUserAddressView> {
  await ensureSchemaReady();
  if(await getPlatformEnvironment()!=="live") throw new PetitionError("practice_profile_disabled","Practice cannot modify a real profile.",403);
  requireLiveOperations("live");
  await db.execute({
    sql: `INSERT INTO clarion_user_addresses (
            user_id, legal_name, district_code, district_name,
            municipality_code, municipality_name, ward, village, landmark, street_address, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(user_id) DO UPDATE SET
            legal_name = excluded.legal_name,
            district_code = excluded.district_code,
            district_name = excluded.district_name,
            municipality_code = excluded.municipality_code,
            municipality_name = excluded.municipality_name,
            ward = excluded.ward,
            village = excluded.village,
            landmark = excluded.landmark,
            street_address = excluded.street_address,
            updated_at = datetime('now')`,
    args: [
      userId,
      input.legalName.trim(),
      input.districtCode.trim(),
      input.districtName.trim(),
      input.municipalityCode?.trim() || null,
      input.municipalityName?.trim() || null,
      input.ward?.trim() || null,
      input.village?.trim() || null,
      input.landmark?.trim() || null,
      input.streetAddress?.trim() || null,
    ],
  });
  return (await getUserSavedAddress(userId))!;
}

// ── Organizer Lifecycle ─────────────────────────────────────────────────────

export async function createPetitionDraft(
  actor: { userId: string; role: string; displayName: string },
  input: {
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
  },
): Promise<PublicPetitionView> {
  await ensureSchemaReady();
  const config = await getClarionPetitionsConfig();
  const env: PetitionEnvironment = input.environment === "live" ? "live" : "practice";
  await enforceEnvironment(env);

  if (env === "practice" && !config.practiceEnabled) {
    throw new PetitionError("practice_disabled", "Practice petitions are currently disabled by Admin.", 403);
  }
  if (env === "live" && (!config.liveEnabled || !config.liveCreationEnabled)) {
    throw new PetitionError(
      "live_petitions_disabled",
      "Private live draft preparation has not been enabled by Admin.",
      403,
    );
  }
  if (env === "live" && !LIVE_PETITION_OPERATIONS_APPROVED && (input.backupOrganizerName || input.backupOrganizerUserId || input.coverUrl)) requireLiveOperations(env);
  if (!config.allowedEligibilityModes.includes(input.eligibilityMode)) {
    throw new PetitionError("policy_violation", "Selected eligibility mode is not permitted by platform policy.", 400);
  }

  const allowedFields = new Set(config.allowedRequiredFields);
  const requestedFields = (input.requiredFields?.length ? input.requiredFields : ["legal_name", "district", "municipality", "ward", "village", "landmark", "phone"]) as PetitionRequiredField[];
  const sanitizedFields = requestedFields.filter((f) => allowedFields.has(f));
  if (!sanitizedFields.includes("legal_name")) sanitizedFields.unshift("legal_name");
  if (!sanitizedFields.includes("district")) sanitizedFields.push("district");

  // Resolve authority from directory or mark unresolved/unconfirmed (never invent verified status)
  const dirEntry = input.authorityId
    ? config.authoritiesDirectory.find((a) => a.id === input.authorityId && a.environment === env)
    : null;
  const authorityName = dirEntry ? dirEntry.name : input.authorityName?.trim() || null;
  const authorityOffice = dirEntry ? dirEntry.office : input.authorityOffice?.trim() || null;
  const authorityStatus: AuthorityConfirmationStatus = dirEntry
    ? dirEntry.confirmationStatus
    : authorityName
      ? "unconfirmed"
      : "unresolved";

  const legalFormatProfileId = dirEntry?.acceptedFormatProfileId ?? input.legalFormatProfileId ?? "ug-local-council-unconfirmed";
  const petitionId = makeId("pet");
  const versionId = makeId("pver");
  const slug = makeSlug(input.title);
  const disclosure = buildDataDisclosureNotice({
    authorityName,
    authorityOffice,
    requiredFields: sanitizedFields,
    retentionDays: config.retentionDays,
    environment: env,
  });
  const contentHash = computeVersionHash({
    title: input.title.trim(),
    summary: input.summary.trim(),
    requestedAction: input.requestedAction.trim(),
    authorityName,
    authorityOffice,
    eligibilityAreaCode: input.eligibilityMode === "area_restricted" ? input.eligibilityAreaCode?.trim() || null : null,
    requiredFields: sanitizedFields,
    dataDisclosureNotice: disclosure,
  });

  const backupStatus: BackupOrganizerStatus =
    input.backupOrganizerName?.trim() || input.backupOrganizerUserId?.trim() ? "invited" : "none";

  await db.execute({
    sql: `INSERT INTO clarion_petitions (
            id, slug, environment, status, organizer_user_id, organizer_display_name,
            backup_organizer_user_id, backup_organizer_name, backup_organizer_status,
            category, title, summary, requested_action,
            authority_id, authority_name, authority_office, authority_status,
            affected_area_code, affected_area_label,
            eligibility_mode, eligibility_area_code, eligibility_area_label,
            required_fields_json, legal_format_profile_id,
            target_signatures, deadline_at, planned_submission_at,
            current_version_id, current_version_number, policy_version_snapshot_json, cover_url
          ) VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    args: [
      petitionId,
      slug,
      env,
      actor.userId,
      actor.displayName,
      input.backupOrganizerUserId?.trim() || null,
      input.backupOrganizerName?.trim() || null,
      backupStatus,
      input.category.trim(),
      input.title.trim(),
      input.summary.trim(),
      input.requestedAction.trim(),
      dirEntry?.id ?? null,
      authorityName,
      authorityOffice,
      authorityStatus,
      input.affectedAreaCode?.trim() || null,
      input.affectedAreaLabel.trim(),
      input.eligibilityMode,
      input.eligibilityMode === "area_restricted" ? input.eligibilityAreaCode?.trim() || null : null,
      input.eligibilityMode === "area_restricted" ? input.eligibilityAreaLabel?.trim() || null : null,
      JSON.stringify(sanitizedFields),
      legalFormatProfileId,
      input.targetSignatures ?? null,
      input.deadlineAt ?? null,
      input.plannedSubmissionAt ?? null,
      versionId,
      JSON.stringify({
        retentionDays: config.retentionDays,
        assistedVerificationEnabled: config.assistedVerificationEnabled,
        capturedAt: new Date().toISOString(),
      }),
      input.coverUrl?.trim() || "/clarion/streetlights.webp",
    ],
  });

  await db.execute({
    sql: `INSERT INTO clarion_petition_versions (
            id, petition_id, version_number, title, summary, requested_action,
            authority_name, authority_office, authority_status,
            eligibility_area_code, eligibility_area_label, required_fields_json,
            data_disclosure_notice, content_hash, change_reason, requires_reconsent, created_by_user_id
          ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Initial draft', 0, ?)`,
    args: [
      versionId,
      petitionId,
      input.title.trim(),
      input.summary.trim(),
      input.requestedAction.trim(),
      authorityName,
      authorityOffice,
      authorityStatus,
      input.eligibilityMode === "area_restricted" ? input.eligibilityAreaCode?.trim() || null : null,
      input.eligibilityMode === "area_restricted" ? input.eligibilityAreaLabel?.trim() || null : null,
      JSON.stringify(sanitizedFields),
      disclosure,
      contentHash,
      actor.userId,
    ],
  });

  await addTimelineEvent({
    petitionId,
    eventType: "draft_created",
    visibility: "organizer",
    title: "Petition draft created",
    body: `Draft saved in ${env} mode. Name a backup organizer before publishing.`,
    actorRole: "organizer",
  });

  await queuePetitionNotice(petitionId,"backup_invited",input.backupOrganizerUserId,"Backup organizer invitation","Review the petition and accept or decline. Access to personal signer records is not granted by invitation.");
  return getPetitionBySlugOrId(petitionId, actor);
}

export async function requireOrganizerOrAdmin(
  petitionId: string,
  actor: { userId: string; role: string },
  opts?: { allowAcceptedBackup?: boolean; requireRegisterAccess?: boolean; allowPrivateDraft?: boolean },
): Promise<Record<string, unknown>> {
  const res = await db.execute({ sql: "SELECT * FROM clarion_petitions WHERE id = ? LIMIT 1", args: [petitionId] });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new PetitionError("not_found", "Petition not found.", 404);
  await enforceEnvironment(String(row.environment) as PetitionEnvironment);

  if (row.environment === "live" && !LIVE_PETITION_OPERATIONS_APPROVED && !(opts?.allowPrivateDraft && row.status === "draft" && (actor.userId === row.organizer_user_id || actor.role === "admin"))) requireLiveOperations(String(row.environment));
  const isAdmin = actor.role === "admin";
  const isOrganizer = String(row.organizer_user_id) === actor.userId;
  const isAcceptedBackup =
    Boolean(row.backup_organizer_user_id) &&
    String(row.backup_organizer_user_id) === actor.userId &&
    String(row.backup_organizer_status) === "accepted";

  if (opts?.requireRegisterAccess) {
    const backupApproved = Number(row.backup_register_approved ?? 0) === 1;
    if (!isAdmin && !isOrganizer && !(isAcceptedBackup && backupApproved)) {
      throw new PetitionError(
        "forbidden",
        "Register access is restricted to the petition organizer, an explicitly approved backup organizer, or an authorized admin.",
        403,
      );
    }
    return row;
  }

  if (!isAdmin && !isOrganizer && !(opts?.allowAcceptedBackup && isAcceptedBackup)) {
    throw new PetitionError("forbidden", "You do not have permission to manage this petition.", 403);
  }
  return row;
}

export async function updatePetitionDraft(
  petitionId: string,
  actor: { userId: string; role: string },
  patch: Partial<{
    category: string;
    title: string;
    summary: string;
    requestedAction: string;
    authorityName: string | null;
    authorityOffice: string | null;
    affectedAreaCode: string | null;
    affectedAreaLabel: string;
    eligibilityMode: EligibilityMode;
    eligibilityAreaCode: string | null;
    eligibilityAreaLabel: string | null;
    targetSignatures: number | null;
    deadlineAt: string | null;
    plannedSubmissionAt: string | null;
    backupOrganizerName: string | null;
    backupOrganizerUserId: string | null;
  }>,
): Promise<PublicPetitionView> {
  await ensureSchemaReady();
  const row = await requireOrganizerOrAdmin(petitionId, actor, { allowPrivateDraft: true });
  if (row.environment === "live" && !LIVE_PETITION_OPERATIONS_APPROVED && (patch.backupOrganizerName || patch.backupOrganizerUserId)) requireLiveOperations("live");
  if (String(row.status) !== "draft") {
    throw new PetitionError(
      "wording_locked",
      "Once a petition is published, material wording is frozen. Use the formal version amendment flow so prior signers can review and re-consent.",
      409,
    );
  }
  const config = await getClarionPetitionsConfig();
  const title = patch.title?.trim() ?? String(row.title);
  const summary = patch.summary?.trim() ?? String(row.summary);
  const requestedAction = patch.requestedAction?.trim() ?? String(row.requested_action);
  const authorityName = patch.authorityName !== undefined ? patch.authorityName?.trim() || null : (row.authority_name ? String(row.authority_name) : null);
  const authorityOffice = patch.authorityOffice !== undefined ? patch.authorityOffice?.trim() || null : (row.authority_office ? String(row.authority_office) : null);
  const authorityStatus: AuthorityConfirmationStatus = authorityName
    ? (String(row.authority_status) === "verified" && authorityName === row.authority_name ? "verified" : "unconfirmed")
    : "unresolved";
  const eligibilityMode = patch.eligibilityMode ?? (String(row.eligibility_mode) as EligibilityMode);
  const eligibilityAreaCode =
    eligibilityMode === "area_restricted"
      ? (patch.eligibilityAreaCode !== undefined ? patch.eligibilityAreaCode : (row.eligibility_area_code ? String(row.eligibility_area_code) : null))
      : null;
  const eligibilityAreaLabel =
    eligibilityMode === "area_restricted"
      ? (patch.eligibilityAreaLabel !== undefined ? patch.eligibilityAreaLabel : (row.eligibility_area_label ? String(row.eligibility_area_label) : null))
      : null;
  const backupName = patch.backupOrganizerName !== undefined ? patch.backupOrganizerName?.trim() || null : (row.backup_organizer_name ? String(row.backup_organizer_name) : null);
  const backupUid = patch.backupOrganizerUserId !== undefined ? patch.backupOrganizerUserId?.trim() || null : (row.backup_organizer_user_id ? String(row.backup_organizer_user_id) : null);
  const backupStatus: BackupOrganizerStatus =
    backupName || backupUid
      ? (String(row.backup_organizer_status) === "accepted" && backupUid === row.backup_organizer_user_id ? "accepted" : "invited")
      : "none";

  const requiredFields = safeJsonParse<PetitionRequiredField[]>(row.required_fields_json, ["legal_name", "district", "phone"]);
  const disclosure = buildDataDisclosureNotice({
    authorityName,
    authorityOffice,
    requiredFields,
    retentionDays: config.retentionDays,
    environment: String(row.environment) as PetitionEnvironment,
  });
  const contentHash = computeVersionHash({
    title,
    summary,
    requestedAction,
    authorityName,
    authorityOffice,
    eligibilityAreaCode,
    requiredFields,
    dataDisclosureNotice: disclosure,
  });

  await db.execute({
    sql: `UPDATE clarion_petitions
          SET category = ?, title = ?, summary = ?, requested_action = ?,
              authority_name = ?, authority_office = ?, authority_status = ?,
              affected_area_code = ?, affected_area_label = ?,
              eligibility_mode = ?, eligibility_area_code = ?, eligibility_area_label = ?,
              target_signatures = ?, deadline_at = ?, planned_submission_at = ?,
              backup_organizer_name = ?, backup_organizer_user_id = ?, backup_organizer_status = ?,
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      patch.category?.trim() ?? String(row.category),
      title,
      summary,
      requestedAction,
      authorityName,
      authorityOffice,
      authorityStatus,
      patch.affectedAreaCode !== undefined ? patch.affectedAreaCode : (row.affected_area_code ? String(row.affected_area_code) : null),
      patch.affectedAreaLabel?.trim() ?? String(row.affected_area_label),
      eligibilityMode,
      eligibilityAreaCode,
      eligibilityAreaLabel,
      patch.targetSignatures !== undefined ? patch.targetSignatures : (row.target_signatures != null ? Number(row.target_signatures) : null),
      patch.deadlineAt !== undefined ? patch.deadlineAt : (row.deadline_at ? String(row.deadline_at) : null),
      patch.plannedSubmissionAt !== undefined ? patch.plannedSubmissionAt : (row.planned_submission_at ? String(row.planned_submission_at) : null),
      backupName,
      backupUid,
      backupStatus,
      petitionId,
    ],
  });

  await db.execute({
    sql: `UPDATE clarion_petition_versions
          SET title = ?, summary = ?, requested_action = ?, authority_name = ?, authority_office = ?,
              authority_status = ?, eligibility_area_code = ?, eligibility_area_label = ?,
              data_disclosure_notice = ?, content_hash = ?
          WHERE id = ?`,
    args: [
      title,
      summary,
      requestedAction,
      authorityName,
      authorityOffice,
      authorityStatus,
      eligibilityAreaCode,
      eligibilityAreaLabel,
      disclosure,
      contentHash,
      String(row.current_version_id),
    ],
  });

  return getPetitionBySlugOrId(petitionId, actor);
}

export async function publishPetition(
  petitionId: string,
  actor: { userId: string; role: string },
): Promise<PublicPetitionView> {
  await ensureSchemaReady();
  await assertNotEmergencyStopped();
  const config = await getClarionPetitionsConfig();
  const row = await requireOrganizerOrAdmin(petitionId, actor);
  if (String(row.status) !== "draft") {
    throw new PetitionError("invalid_state", "Only draft petitions can be published.", 409);
  }
  const env = String(row.environment) as PetitionEnvironment;
  if (env === "live" && (!config.liveEnabled || !config.liveCreationEnabled)) {
    throw new PetitionError("live_petitions_disabled", "Live petitions are currently disabled by Admin.", 403);
  }
  if (env === "live" && String(row.authority_status) !== "verified") {
    throw new PetitionError(
      "unresolved_authority",
      "A verified receiving authority is required before publishing a live petition. Save as a private draft or request staff authority verification.",
      409,
    );
  }
  if((env==="live"&&(!row.backup_organizer_user_id||row.backup_organizer_user_id===actor.userId||row.backup_organizer_status!=="accepted"))||(!row.backup_organizer_name&&!row.backup_organizer_user_id)){
    throw new PetitionError(
      "backup_required",
      "Name a backup organizer before publishing and collecting signatures.",
      400,
    );
  }

  await db.execute({
    sql: "UPDATE clarion_petitions SET status = 'collecting', updated_at = datetime('now') WHERE id = ?",
    args: [petitionId],
  });
  await addTimelineEvent({
    petitionId,
    eventType: "published",
    title: `Petition published (v${row.current_version_number})`,
    body: "Material wording is now locked for signing. Any future change to the requested action, recipient, or disclosure will require renewed consent.",
    actorRole: "organizer",
  });
  await addPetitionAudit({
    petitionId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "petition_published",
    targetType: "petition",
    targetId: petitionId,
  });

  return getPetitionBySlugOrId(petitionId, actor);
}

export async function respondBackupInvitation(
  petitionId: string,
  actor: { userId: string; role: string },
  accept: boolean,
): Promise<PublicPetitionView> {
  await ensureSchemaReady();
  const res = await db.execute({ sql: "SELECT * FROM clarion_petitions WHERE id = ? LIMIT 1", args: [petitionId] });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new PetitionError("not_found", "Petition not found.", 404);
  await enforceEnvironment(String(row.environment) as PetitionEnvironment);
  requireLiveOperations(String(row.environment));
  if (actor.role !== "admin" && String(row.backup_organizer_user_id ?? "") !== actor.userId) {
    throw new PetitionError("forbidden", "Only the designated backup organizer can respond to this invitation.", 403);
  }
  const nextStatus: BackupOrganizerStatus = accept ? "accepted" : "declined";
  await db.execute({
    sql: "UPDATE clarion_petitions SET backup_organizer_status = ?, updated_at = datetime('now') WHERE id = ?",
    args: [nextStatus, petitionId],
  });
  await addTimelineEvent({
    petitionId,
    eventType: accept ? "backup_accepted" : "backup_declined",
    visibility: "organizer",
    title: accept ? "Backup organizer accepted role" : "Backup organizer declined role",
    body: accept
      ? "Backup organizer accepted responsibility. Note: backup does NOT automatically inherit private signer register access without review and approval."
      : "Designated backup organizer declined. Please nominate another backup organizer.",
    actorRole: "backup",
  });
  return getPetitionBySlugOrId(petitionId, actor);
}

/**
 * Formal material wording / recipient change after signing has begun.
 * Retains the original immutable version, creates a new version, and marks
 * prior eligible signatures as `superseded_reconsent_required` when material
 * wording, recipient, or disclosure changes.
 */
export async function amendPetitionVersion(
  petitionId: string,
  actor: { userId: string; role: string },
  input: {
    title?: string;
    summary?: string;
    requestedAction?: string;
    authorityName?: string | null;
    authorityOffice?: string | null;
    changeReason: string;
    requiresReconsent?: boolean;
  },
): Promise<{ petition: PublicPetitionView; invalidatedConsents: number }> {
  await ensureSchemaReady();
  const config = await getClarionPetitionsConfig();
  const row = await requireOrganizerOrAdmin(petitionId, actor);
  if (["submitted", "acknowledged", "response_received", "resolved", "partly_resolved", "declined","redirected"].includes(String(row.status))) {
    throw new PetitionError(
      "already_submitted",
      "Cannot alter wording after official submission. Record a redirection or follow-up update instead.",
      409,
    );
  }

  const nextTitle = input.title?.trim() ?? String(row.title);
  const nextSummary = input.summary?.trim() ?? String(row.summary);
  const nextAction = input.requestedAction?.trim() ?? String(row.requested_action);
  const nextAuthority = input.authorityName !== undefined ? input.authorityName?.trim() || null : (row.authority_name ? String(row.authority_name) : null);
  const nextOffice = input.authorityOffice !== undefined ? input.authorityOffice?.trim() || null : (row.authority_office ? String(row.authority_office) : null);
  const nextAuthStatus: AuthorityConfirmationStatus = nextAuthority
    ? (String(row.authority_status) === "verified" && nextAuthority === row.authority_name ? "verified" : "unconfirmed")
    : "unresolved";

  const materialChanged =
    nextTitle !== String(row.title) ||
    nextAction !== String(row.requested_action) ||
    nextAuthority !== (row.authority_name ? String(row.authority_name) : null) ||
    nextOffice !== (row.authority_office ? String(row.authority_office) : null);

  const requiresReconsent = true;
  const requiredFields = safeJsonParse<PetitionRequiredField[]>(row.required_fields_json, ["legal_name", "district", "phone"]);
  const disclosure = buildDataDisclosureNotice({
    authorityName: nextAuthority,
    authorityOffice: nextOffice,
    requiredFields,
    retentionDays: config.retentionDays,
    environment: String(row.environment) as PetitionEnvironment,
  });

  const nextVersionNumber = Number(row.current_version_number) + 1;
  const versionId = makeId("pver");
  const contentHash = computeVersionHash({
    title: nextTitle,
    summary: nextSummary,
    requestedAction: nextAction,
    authorityName: nextAuthority,
    authorityOffice: nextOffice,
    eligibilityAreaCode: row.eligibility_area_code ? String(row.eligibility_area_code) : null,
    requiredFields,
    dataDisclosureNotice: disclosure,
  });

  await db.execute({
    sql: `INSERT INTO clarion_petition_versions (
            id, petition_id, version_number, title, summary, requested_action,
            authority_name, authority_office, authority_status,
            eligibility_area_code, eligibility_area_label, required_fields_json,
            data_disclosure_notice, content_hash, change_reason, requires_reconsent, created_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      versionId,
      petitionId,
      nextVersionNumber,
      nextTitle,
      nextSummary,
      nextAction,
      nextAuthority,
      nextOffice,
      nextAuthStatus,
      row.eligibility_area_code ? String(row.eligibility_area_code) : null,
      row.eligibility_area_label ? String(row.eligibility_area_label) : null,
      JSON.stringify(requiredFields),
      disclosure,
      contentHash,
      input.changeReason.trim(),
      requiresReconsent ? 1 : 0,
      actor.userId,
    ],
  });

  await db.execute({
    sql: `UPDATE clarion_petitions
          SET title = ?, summary = ?, requested_action = ?,
              authority_name = ?, authority_office = ?, authority_status = ?,
              current_version_id = ?, current_version_number = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      nextTitle,
      nextSummary,
      nextAction,
      nextAuthority,
      nextOffice,
      nextAuthStatus,
      versionId,
      nextVersionNumber,
      petitionId,
    ],
  });

  let invalidatedConsents = 0;
  if (requiresReconsent) {
    const upd = await db.execute({
      sql: `UPDATE clarion_petition_signatures
            SET signature_state = 'superseded_reconsent_required', updated_at = datetime('now')
            WHERE petition_id = ? AND signature_state IN ('eligible','pending_review') AND version_id != ?`,
      args: [petitionId,versionId],
    });
    invalidatedConsents = upd.rowsAffected;
    await recomputePetitionTargetStatus(petitionId);
  }
  await invalidateStaleExportRequests(petitionId, `Petition amended to v${nextVersionNumber}`);

  await addTimelineEvent({
    petitionId,
    eventType: "version_amended",
    title: `Petition updated to v${nextVersionNumber}`,
    body: requiresReconsent
      ? `Material wording or recipient changed (${input.changeReason.trim()}). ${invalidatedConsents} prior eligible signature(s) paused until signers confirm renewed consent.`
      : `Non-material update recorded (${input.changeReason.trim()}).`,
    actorRole: "organizer",
  });

  return { petition: await getPetitionBySlugOrId(petitionId, actor), invalidatedConsents };
}

export async function addPetitionEvidence(
  petitionId: string,
  actor: { userId: string; role: string },
  input: { title: string; description?: string | null; kind: "photo" | "document"; publicUrl?: string | null },
): Promise<PetitionEvidenceView> {
  await ensureSchemaReady();
  const config = await getClarionPetitionsConfig();
  await requireOrganizerOrAdmin(petitionId, actor, { allowAcceptedBackup: true });

  const countRes = await db.execute({
    sql: "SELECT COUNT(*) AS c FROM clarion_petition_evidence WHERE petition_id = ?",
    args: [petitionId],
  });
  if (Number(countRes.rows[0]?.c ?? 0) >= config.maxEvidenceFiles) {
    throw new PetitionError("limit_reached", `Maximum of ${config.maxEvidenceFiles} evidence items per petition.`, 400);
  }

  const id = makeId("pev");
  await db.execute({
    sql: `INSERT INTO clarion_petition_evidence (
            id, petition_id, uploaded_by_user_id, title, description, kind, public_url, privacy_reviewed, moderation_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'pending')`,
    args: [id, petitionId, actor.userId, input.title.trim(), input.description?.trim() || null, input.kind, input.publicUrl?.trim() || null],
  });

  await db.execute({
    sql: `INSERT INTO clarion_petition_reviews (id, petition_id, signature_id, kind, status, reason)
          VALUES (?, ?, NULL, 'evidence_privacy', 'pending', ?)`,
    args: [makeId("prev"), petitionId, `Review evidence "${input.title.trim()}" for private personal details before public display.`],
  });

  await addTimelineEvent({
    petitionId,
    eventType: "evidence_submitted",
    visibility: "organizer",
    title: "Supporting evidence uploaded for privacy review",
    body: `"${input.title.trim()}" is stored separately from the signer register and awaits privacy moderation before public release.`,
    actorRole: "organizer",
  });

  return {
    id,
    petitionId,
    title: input.title.trim(),
    description: input.description?.trim() || null,
    kind: input.kind,
    publicUrl: input.publicUrl?.trim() || null,
    privacyReviewed: false,
    moderationStatus: "pending",
    moderationNote: null,
    createdAt: new Date().toISOString(),
  };
}

export async function setPetitionLifecycleStatus(
  petitionId: string,
  actor: { userId: string; role: string },
  input: { status: "closed" | "ready" | "not_submitted"; plannedSubmissionAt?: string | null; note?: string | null },
): Promise<PublicPetitionView> {
  await ensureSchemaReady();
  const row = await requireOrganizerOrAdmin(petitionId, actor, { allowAcceptedBackup: true });
  const current = String(row.status) as PetitionStatus;
  if (["submitted", "acknowledged", "response_received", "resolved", "partly_resolved", "declined","redirected"].includes(current)) {
    throw new PetitionError("invalid_state", "Petition has already been submitted.", 409);
  }

  await db.execute({
    sql: `UPDATE clarion_petitions
          SET status = ?, planned_submission_at = COALESCE(?, planned_submission_at),
              outcome_summary = CASE WHEN ? = 'not_submitted' THEN COALESCE(?, 'Closed honestly as not submitted.') ELSE outcome_summary END,
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [input.status, input.plannedSubmissionAt ?? null, input.status, input.note?.trim() || null, petitionId],
  });

  await addTimelineEvent({
    petitionId,
    eventType: `status_${input.status}`,
    title:
      input.status === "not_submitted"
        ? "Petition closed as not submitted"
        : input.status === "ready"
          ? "Petition marked ready for submission"
          : "Petition closed for new signatures",
    body:
      input.note?.trim() ||
      (input.status === "not_submitted"
        ? "No authorized organizer completed handover. Records are retained under privacy protection and no register was sent."
        : input.status === "ready"
          ? `Prepared for submission${input.plannedSubmissionAt ? ` (planned handover: ${input.plannedSubmissionAt})` : ""}. Marking ready does NOT submit the petition.`
          : "Signing window closed by organizer."),
    actorRole: actor.role === "admin" ? "admin" : "organizer",
  });

  await scheduleRetention(petitionId);
  return getPetitionBySlugOrId(petitionId, actor);
}

// ── Signing, Receipt, Corrections, Withdrawals & Appeals ────────────────────

async function buildReceiptView(sigRow: Record<string, unknown>, receiptCodePlain?: string): Promise<SignerReceiptView> {
  const petitionRes = await db.execute({
    sql: "SELECT slug, title, environment FROM clarion_petitions WHERE id = ? LIMIT 1",
    args: [String(sigRow.petition_id)],
  });
  const verRes = await db.execute({
    sql: "SELECT requested_action, content_hash FROM clarion_petition_versions WHERE id = ? LIMIT 1",
    args: [String(sigRow.version_id)],
  });
  const amendRes = await db.execute({
    sql: "SELECT id, kind, post_submission, reason, created_at FROM clarion_petition_signature_amendments WHERE signature_id = ? ORDER BY created_at DESC",
    args: [String(sigRow.id)],
  });

  const address: StructuredUgandaAddress = {
    districtCode: String(sigRow.address_district_code),
    districtName: String(sigRow.address_district_name),
    municipalityCode: sigRow.address_municipality_code ? String(sigRow.address_municipality_code) : null,
    municipalityName: sigRow.address_municipality_name ? String(sigRow.address_municipality_name) : null,
    ward: sigRow.address_ward ? String(sigRow.address_ward) : null,
    village: sigRow.address_village ? String(sigRow.address_village) : null,
    landmark: sigRow.address_landmark ? String(sigRow.address_landmark) : null,
    streetAddress: sigRow.address_street ? String(sigRow.address_street) : null,
  };

  const submittedPkgId = sigRow.submitted_in_package_id ? String(sigRow.submitted_in_package_id) : null;
  const postSubmissionRequests = submittedPkgId ? await listPostSubmissionRequestsBySignature(String(sigRow.id)) : [];
  const disclosureScope = safeJsonParse<string[]>(sigRow.consent_scope_json, []);
  const withdrawn = String(sigRow.signature_state) === "withdrawn";
  const disclosureSummary = submittedPkgId
    ? {
        alreadyDisclosedTo: String(sigRow.consent_recipient),
        disclosedFields: disclosureScope,
        peebeeChanged: withdrawn
          ? "Peebee marked your signature withdrawn, stopped any further unauthorized disclosure, and logged a dated withdrawal addendum."
          : "Peebee preserved the immutable historical submission snapshot and recorded any correction addenda.",
        outsidePeebeeControl:
          "Copies already handed over to the receiving authority cannot be erased by Peebee; official record changes depend on the authority's verified procedure.",
      }
    : null;

  return {
    signatureId: String(sigRow.id),
    signerRef: String(sigRow.signer_ref),
    ...(receiptCodePlain ? { receiptCode: receiptCodePlain } : {}),
    petitionId: String(sigRow.petition_id),
    petitionSlug: String(petitionRes.rows[0]?.slug ?? ""),
    petitionTitle: String(petitionRes.rows[0]?.title ?? ""),
    environment: String(sigRow.environment) as PetitionEnvironment,
    versionNumber: Number(sigRow.version_number),
    versionHash: String(verRes.rows[0]?.content_hash ?? sigRow.consent_text_hash),
    requestedActionSnapshot: String(verRes.rows[0]?.requested_action ?? ""),
    recipientSnapshot: String(sigRow.consent_recipient),
    dataDisclosureScope: disclosureScope,
    legalName: String(sigRow.legal_name),
    address,
    formattedAddress: formatUgandaAddress(address),
    phoneMasked: maskPhone(String(sigRow.phone_e164)),
    phoneStatus: String(sigRow.phone_status) as SignerReceiptView["phoneStatus"],
    identityStatus: String(sigRow.identity_status) as SignerReceiptView["identityStatus"],
    residencyStatus: String(sigRow.residency_status) as SignerReceiptView["residencyStatus"],
    signatureState: String(sigRow.signature_state) as SignatureState,
    duplicateFlag: Number(sigRow.duplicate_flag) === 1,
    duplicateReason: sigRow.duplicate_reason ? String(sigRow.duplicate_reason) : null,
    assistedVerification: Number(sigRow.assisted_verification) === 1,
    canEditOrWithdrawDirectly: !submittedPkgId,
    postSubmissionNote: submittedPkgId
      ? "Your signature was included in an immutable submitted package. Clarifications or withdrawal requests are recorded as dated addenda for the receiving authority; copies already handed over cannot be physically erased."
      : null,
    submittedInPackageId: submittedPkgId,
    signedAt: String(sigRow.created_at),
    withdrawnAt: sigRow.withdrawn_at ? String(sigRow.withdrawn_at) : null,
    amendments: amendRes.rows.map((a) => ({
      id: String(a.id),
      kind: String(a.kind) as SignerReceiptView["amendments"][number]["kind"],
      postSubmission: Number(a.post_submission) === 1,
      reason: a.reason ? String(a.reason) : null,
      createdAt: String(a.created_at),
    })),
    disclosureSummary,
    postSubmissionRequests,
  };
}

export async function signPetition(opts: {
  slugOrId: string;
  viewer?: { userId: string; role: string } | null;
  verifiedPhoneFromProof?: string | null;
  input: {
    idempotencyKey: string;
    versionId:string;
    versionHash:string;
    legalName: string;
    address: StructuredUgandaAddress;
    phone: string;
    assistedVerification?: boolean;
    assistedNote?: string | null;
    consentAssent: boolean;
    consentDisclosure: boolean;
    saveToProfile?: boolean;
    signerRelationship?: string;
  };
},retryRace=true): Promise<{ receipt: SignerReceiptView; idempotentReplay: boolean }> {
  await ensureSchemaReady();
  await assertNotEmergencyStopped();
  const config = await getClarionPetitionsConfig();

  if (opts.slugOrId === PRACTICE_PILOT_SLUG || opts.slugOrId === "pet_nakiwogo_practice") {
    await ensurePracticePilotPetition();
  }

  const pRes = await db.execute({
    sql: "SELECT * FROM clarion_petitions WHERE slug = ? OR id = ? LIMIT 1",
    args: [opts.slugOrId, opts.slugOrId],
  });
  const pet = pRes.rows[0] as Record<string, unknown> | undefined;
  if (!pet) throw new PetitionError("not_found", "Petition not found.", 404);

  const petitionId = String(pet.id);
  const versionId = String(pet.current_version_id);
  const versionNumber = Number(pet.current_version_number);
  const env = String(pet.environment) as PetitionEnvironment;
  const status = String(pet.status) as PetitionStatus;
  await enforceEnvironment(env);
  if(env==="practice"&&(!/^Synthetic\b/i.test(opts.input.legalName)||!/^\+256700910\d{3}$/.test(normalizePhone(opts.input.phone)??""))) throw new PetitionError("synthetic_only","Use a name beginning Synthetic and a fictional phone +256700910000–999.",400);
  if (env === "live" && (!LIVE_PETITION_OPERATIONS_APPROVED || !config.liveEnabled || !config.liveSigningEnabled || pet.authority_status!=="verified" || !config.legalFormatProfiles.some(p=>p.id===pet.legal_format_profile_id&&p.confirmationStatus==="confirmed"&&p.acceptsDigitalAssent) || !config.authoritiesDirectory.some(a=>a.id===pet.authority_id&&a.environment==="live"&&a.confirmationStatus==="verified"&&a.acceptedFormatProfileId===pet.legal_format_profile_id))) {
    throw new PetitionError(
      "live_signing_disabled",
      "Live petition signing is currently disabled until authority acceptance and privacy sign-off are complete.",
      403,
    );
  }
  if (!opts.viewer && !config.guestSigningEnabled) {
    throw new PetitionError("auth_required", "Please sign in to Peebee to sign this petition.", 401);
  }

  const idemKey=opts.input.idempotencyKey.trim();
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idemKey)) throw new PetitionError("invalid_idempotency_key","Use a random request key.",400);
  // Explicit digital assent & disclosure consent required
  if (!opts.input.consentAssent || !opts.input.consentDisclosure) {
    throw new PetitionError(
      "consent_required",
      "Both explicit assent to the petition wording and consent to attach your required details to the restricted register are mandatory.",
      400,
    );
  }

  const legalName = opts.input.legalName.trim();
  if (legalName.length < 2) {
    throw new PetitionError("missing_legal_name", "Enter your full legal name.", 400);
  }

  const normalizedPhone = normalizePhone(opts.input.phone);
  if (!normalizedPhone) {
    throw new PetitionError("invalid_phone", "Enter a valid Ugandan phone number.", 400);
  }

  const addr=opts.input.address;
  const district=findUgandaAreaOption(addr.districtCode), municipality=addr.municipalityCode?findUgandaAreaOption(addr.municipalityCode):null;
  if(!district||district.level!=="district"||district.districtName.toLowerCase()!==addr.districtName.trim().toLowerCase()||(addr.municipalityCode&&(!municipality||municipality.districtCode!==district.districtCode))) throw new PetitionError("invalid_address_area","Select a recognized district and matching municipality.",400);
  if (!addr.districtCode?.trim() || !addr.districtName?.trim()) {
    throw new PetitionError("missing_address", "Select your district.", 400);
  }
  // Structured Ugandan address accepts village/ward/landmark without requiring a numbered street address.
  if (!addr.ward?.trim() && !addr.village?.trim() && !addr.landmark?.trim() && !addr.streetAddress?.trim()) {
    throw new PetitionError(
      "missing_locality",
      "Provide your ward, village/cell, or a recognizable landmark (a numbered street address is not required).",
      400,
    );
  }

  // Geographic eligibility check (NEVER uses GPS or IP)
  if (String(pet.eligibility_mode) === "area_restricted") {
    const geo = matchesGeographicEligibility(
      pet.eligibility_area_code ? String(pet.eligibility_area_code) : null,
      addr,
    );
    if (!geo.eligible) {
      throw new PetitionError("ineligible_area", geo.reason, 400);
    }
  }

  // Phone verification check vs assisted review
  const assisted = Boolean(opts.input.assistedVerification);
  if (assisted && !config.assistedVerificationEnabled) {
    throw new PetitionError("assisted_disabled", "Assisted verification is not enabled.", 400);
  }

  const phoneConfirmed = Boolean(
    opts.verifiedPhoneFromProof && normalizePhone(opts.verifiedPhoneFromProof) === normalizedPhone,
  );
  if (!phoneConfirmed && !assisted) {
    throw new PetitionError(
      "phone_verification_required",
      "Verify control of your phone number with a code, or choose Assisted Verification if you share a phone or cannot receive OTPs.",
      400,
    );
  }

  const attemptHash=keyedFingerprint(JSON.stringify({versionId:opts.input.versionId,versionHash:opts.input.versionHash,address:addr,phone:normalizedPhone,legalName,consentAssent:opts.input.consentAssent,consentDisclosure:opts.input.consentDisclosure,assisted:Boolean(opts.input.assistedVerification),assistedNote:opts.input.assistedNote?.trim()||null,viewerId:opts.viewer?.userId??null}));
  const existingIdem=await db.execute({sql:"SELECT * FROM clarion_petition_signatures WHERE petition_id=? AND version_id=? AND idempotency_key=? LIMIT 1",args:[petitionId,opts.input.versionId,idemKey]});
  if(existingIdem.rows[0]){
    const existing=existingIdem.rows[0] as Record<string,unknown>;
    if(existing.request_hash!==attemptHash) throw new PetitionError("request_conflict","Request key already used.",409);
    return {receipt:await buildReceiptView(existing,receiptForAttempt(String(existing.id),idemKey)),idempotentReplay:true};
  }
  if(!["collecting","target_reached"].includes(status)) throw new PetitionError("not_collecting","Petition is not accepting signatures.",409);
  if(opts.input.versionId!==versionId) throw new PetitionError("version_changed","Read and consent to latest wording.",409);

  // Duplicate & shared-phone detection (flag for review rather than rejecting families)
  const phoneHash = keyedFingerprint("phone:"+normalizedPhone);
  const dupPhoneRes = await db.execute({
    sql: `SELECT id, legal_name, signature_state FROM clarion_petition_signatures
          WHERE petition_id = ? AND version_id=? AND (phone_hash = ? OR (user_id IS NOT NULL AND user_id=?)) AND signature_state != 'withdrawn' LIMIT 1`,
    args: [petitionId, versionId, phoneHash, opts.viewer?.userId??null],
  });
  const dupNameAddrRes = await db.execute({
    sql: `SELECT id FROM clarion_petition_signatures
          WHERE petition_id = ? AND version_id=? AND LOWER(legal_name) = ? AND LOWER(COALESCE(address_village, '')) = ? AND signature_state != 'withdrawn' LIMIT 1`,
    args: [petitionId, versionId, legalName.toLowerCase(), (addr.village ?? "").trim().toLowerCase()],
  });

  let duplicateFlag = 0;
  let duplicateReason: string | null = null;
  let reviewKind: "shared_phone" | "duplicate_flag" | "assisted_verification" | null = null;

  if (dupPhoneRes.rows[0]) {
    duplicateFlag = 1;
    const samePerson = String(dupPhoneRes.rows[0].legal_name).trim().toLowerCase() === legalName.toLowerCase();
    duplicateReason = samePerson
      ? "A signature with this phone number and name already exists on this petition; routed to review to prevent double-counting."
      : "This phone number is already used by another signer (e.g. shared household phone). Flagged for fair review instead of automatic rejection.";
    reviewKind = samePerson ? "duplicate_flag" : "shared_phone";
  } else if (dupNameAddrRes.rows[0]) {
    duplicateFlag = 1;
    duplicateReason = "Matching name and village found on this petition; flagged for review to confirm distinct residents.";
    reviewKind = "duplicate_flag";
  } else if (assisted) {
    reviewKind = "assisted_verification";
  }

  const phoneStatus = phoneConfirmed ? "phone_confirmed" : "assisted_review";
  const needsReview = Boolean(duplicateFlag || assisted);
  const signatureState: SignatureState = needsReview ? "pending_review" : "eligible";
  const residencyStatus = needsReview ? "review_pending" : "self_declared";

  const verRes = await db.execute({
    sql: "SELECT content_hash, required_fields_json FROM clarion_petition_versions WHERE id = ? LIMIT 1",
    args: [versionId],
  });
  const versionHash = String(verRes.rows[0]?.content_hash ?? "");
  if(versionHash!==opts.input.versionHash) throw new PetitionError("version_changed","Review latest wording.",409);
  const scopeJson = String(verRes.rows[0]?.required_fields_json ?? pet.required_fields_json);
  const recipientSnapshot = pet.authority_name
    ? `${String(pet.authority_name)}${pet.authority_office ? ` — ${String(pet.authority_office)}` : ""}`
    : "Unresolved authority (pending confirmation)";

  const sigId = makeId("psig");
  const signerRef = makeSignerRef();
  const receiptCode = receiptForAttempt(sigId,idemKey);
  const receiptTokenHash = sha256Hex(receiptCode);

  try {
  await db.execute({
    sql: `INSERT INTO clarion_petition_signatures (
            id, petition_id, version_id, version_number, environment, signer_ref, idempotency_key,
            user_id, is_guest, legal_name,
            address_district_code, address_district_name, address_municipality_code, address_municipality_name,
            address_ward, address_village, address_landmark, address_street,
            phone_e164, phone_hash, phone_status, identity_status, residency_status, signature_state,
            duplicate_flag, duplicate_reason, assisted_verification, assisted_note,
            consent_assent, consent_disclosure, consent_scope_json, consent_recipient, consent_text_hash,
            receipt_token_hash, eligible_at, request_hash
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'self_declared', ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?)`,
    args: [
      sigId,
      petitionId,
      versionId,
      versionNumber,
      env,
      signerRef,
      idemKey,
      opts.viewer?.userId ?? null,
      opts.viewer ? 0 : 1,
      legalName,
      addr.districtCode.trim(),
      addr.districtName.trim(),
      addr.municipalityCode?.trim() || null,
      addr.municipalityName?.trim() || null,
      addr.ward?.trim() || null,
      addr.village?.trim() || null,
      addr.landmark?.trim() || null,
      addr.streetAddress?.trim() || null,
      normalizedPhone,
      phoneHash,
      phoneStatus,
      residencyStatus,
      signatureState,
      duplicateFlag,
      duplicateReason,
      assisted ? 1 : 0,
      opts.input.assistedNote?.trim() || null,
      scopeJson,
      recipientSnapshot,
      versionHash,
      receiptTokenHash,
      signatureState === "eligible" ? new Date().toISOString() : null,
      attemptHash,
    ],
  });
  } catch(error) {
 const message=String(error);
 if(message.includes("petition_version_or_state_changed")) throw new PetitionError("version_changed","Petition changed before signing.",409);
 if(retryRace&&(message.includes("petition_duplicate_review_required")||message.includes("UNIQUE constraint failed"))) return signPetition(opts,false);
 throw error;
}

  if (reviewKind) {
    await db.execute({
      sql: `INSERT INTO clarion_petition_reviews (id, petition_id, signature_id, kind, status, reason)
            VALUES (?, ?, ?, ?, 'pending', ?)`,
      args: [
        makeId("prev"),
        petitionId,
        sigId,
        reviewKind,
        duplicateReason ?? opts.input.assistedNote?.trim() ?? "Assisted verification requested by signer.",
      ],
    });
  }

  if(env==="live" && opts.viewer && opts.input.saveToProfile) {
    await saveUserAddress(opts.viewer.userId, { ...addr, legalName });
  }

  if (signatureState === "eligible") {
    await recomputePetitionTargetStatus(petitionId);
  }

  const created = await db.execute({ sql: "SELECT * FROM clarion_petition_signatures WHERE id = ?", args: [sigId] });
  return {
    receipt: await buildReceiptView(created.rows[0] as Record<string, unknown>, receiptCode),
    idempotentReplay: false,
  };
}

async function verifySignerReceiptAccess(signerRef: string, receiptCode: string): Promise<Record<string, unknown>> {
  const res = await db.execute({
    sql: "SELECT * FROM clarion_petition_signatures WHERE signer_ref = ? LIMIT 1",
    args: [signerRef.trim().toUpperCase()],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new PetitionError("not_found", "Receipt not found.", 404);
  await enforceEnvironment(String(row.environment) as PetitionEnvironment);
  const expected = String(row.receipt_token_hash);
  const actual = sha256Hex(receiptCode.trim().toUpperCase());
  if (expected !== actual) {
    throw new PetitionError("invalid_receipt_code", "Invalid receipt verification code.", 403);
  }
  return row;
}

export async function lookupSignerReceipt(signerRef: string, receiptCode: string): Promise<SignerReceiptView> {
  await ensureSchemaReady();
  const row = await verifySignerReceiptAccess(signerRef, receiptCode);
  return buildReceiptView(row);
}

export async function correctSignerReceipt(
  signerRef: string,
  input: { receiptCode: string; legalName?: string; address?: StructuredUgandaAddress; reason?: string },
): Promise<SignerReceiptView> {
  await ensureSchemaReady();
  const row = await verifySignerReceiptAccess(signerRef, input.receiptCode);
  const sigId = String(row.id);
  const petitionId = String(row.petition_id);
  const submittedPkgId = row.submitted_in_package_id ? String(row.submitted_in_package_id) : null;

  if (submittedPkgId) {
    // Post-submission: preserve immutable original package, record dated addendum + authority correction request
    const amendId = makeId("pamd");
    const reasonText = input.reason?.trim() || "Signer post-submission detail correction addendum.";
    await db.execute({
      sql: `INSERT INTO clarion_petition_signature_amendments (id, signature_id, petition_id, package_id, kind, post_submission, payload_json, reason, actor_type, actor_id)
            VALUES (?, ?, ?, ?, 'correction', 1, ?, ?, 'signer', ?)`,
      args: [
        amendId,
        sigId,
        petitionId,
        submittedPkgId,
        JSON.stringify({ legalName: input.legalName, address: input.address }),
        reasonText,
        signerRef,
      ],
    });
    await recordPostSubmissionAuthorityRequest({
      petitionId,
      packageId: submittedPkgId,
      signatureId: sigId,
      amendmentId: amendId,
      kind: "correction",
      signerRef,
      reason: reasonText,
    });
    const refreshed = await db.execute({ sql: "SELECT * FROM clarion_petition_signatures WHERE id = ?", args: [sigId] });
    return buildReceiptView(refreshed.rows[0] as Record<string, unknown>);
  }

  // Pre-submission: update directly & recompute geographic eligibility
  const petRes = await db.execute({
    sql: "SELECT eligibility_mode, eligibility_area_code FROM clarion_petitions WHERE id = ?",
    args: [petitionId],
  });
  const pet = petRes.rows[0];
  const nextName = input.legalName?.trim() || String(row.legal_name);
  const nextAddr: StructuredUgandaAddress = input.address ?? {
    districtCode: String(row.address_district_code),
    districtName: String(row.address_district_name),
    municipalityCode: row.address_municipality_code ? String(row.address_municipality_code) : null,
    municipalityName: row.address_municipality_name ? String(row.address_municipality_name) : null,
    ward: row.address_ward ? String(row.address_ward) : null,
    village: row.address_village ? String(row.address_village) : null,
    landmark: row.address_landmark ? String(row.address_landmark) : null,
    streetAddress: row.address_street ? String(row.address_street) : null,
  };

  let nextState = String(row.signature_state) as SignatureState;
  let nextResidency = String(row.residency_status);
  if (nextState !== "withdrawn" && nextState !== "superseded_reconsent_required" && pet && String(pet.eligibility_mode) === "area_restricted") {
    const geo = matchesGeographicEligibility(pet.eligibility_area_code ? String(pet.eligibility_area_code) : null, nextAddr);
    if (!geo.eligible) {
      nextState = "ineligible";
      nextResidency = "ineligible_area";
    } else if (nextState === "ineligible") {
      nextState = Number(row.duplicate_flag) === 1 || Number(row.assisted_verification) === 1 ? "pending_review" : "eligible";
      nextResidency = nextState === "eligible" ? "self_declared" : "review_pending";
    }
  }

  await db.execute({
    sql: `UPDATE clarion_petition_signatures
          SET legal_name = ?, address_district_code = ?, address_district_name = ?,
              address_municipality_code = ?, address_municipality_name = ?,
              address_ward = ?, address_village = ?, address_landmark = ?, address_street = ?,
              residency_status = ?, signature_state = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      nextName,
      nextAddr.districtCode,
      nextAddr.districtName,
      nextAddr.municipalityCode ?? null,
      nextAddr.municipalityName ?? null,
      nextAddr.ward ?? null,
      nextAddr.village ?? null,
      nextAddr.landmark ?? null,
      nextAddr.streetAddress ?? null,
      nextResidency,
      nextState,
      sigId,
    ],
  });

  await db.execute({
    sql: `INSERT INTO clarion_petition_signature_amendments (id, signature_id, petition_id, kind, post_submission, payload_json, reason, actor_type, actor_id)
          VALUES (?, ?, ?, 'correction', 0, ?, ?, 'signer', ?)`,
    args: [makeId("pamd"), sigId, petitionId, JSON.stringify({ legalName: nextName, address: nextAddr }), input.reason?.trim() || "Signer updated details before submission.", signerRef],
  });

  await recomputePetitionTargetStatus(petitionId);
  await invalidateStaleExportRequests(petitionId, "Signer details corrected before submission");
  const refreshed = await db.execute({ sql: "SELECT * FROM clarion_petition_signatures WHERE id = ?", args: [sigId] });
  return buildReceiptView(refreshed.rows[0] as Record<string, unknown>);
}

export async function withdrawSignerReceipt(
  signerRef: string,
  input: { receiptCode: string; reason?: string },
): Promise<SignerReceiptView> {
  await ensureSchemaReady();
  const row = await verifySignerReceiptAccess(signerRef, input.receiptCode);
  const sigId = String(row.id);
  const petitionId = String(row.petition_id);
  const submittedPkgId = row.submitted_in_package_id ? String(row.submitted_in_package_id) : null;
  const reasonText = input.reason?.trim() || (submittedPkgId ? "Post-submission withdrawal addendum recorded for authority." : "Withdrawn before submission.");

  await db.execute({
    sql: `UPDATE clarion_petition_signatures
          SET signature_state = 'withdrawn', withdrawn_at = datetime('now'), withdrawal_reason = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [input.reason?.trim() || "Withdrawn by signer", sigId],
  });

  const amendId = makeId("pamd");
  await db.execute({
    sql: `INSERT INTO clarion_petition_signature_amendments (id, signature_id, petition_id, package_id, kind, post_submission, payload_json, reason, actor_type, actor_id)
          VALUES (?, ?, ?, ?, 'withdrawal', ?, '{}', ?, 'signer', ?)`,
    args: [
      amendId,
      sigId,
      petitionId,
      submittedPkgId,
      submittedPkgId ? 1 : 0,
      reasonText,
      signerRef,
    ],
  });

  if (submittedPkgId) {
    await recordPostSubmissionAuthorityRequest({
      petitionId,
      packageId: submittedPkgId,
      signatureId: sigId,
      amendmentId: amendId,
      kind: "withdrawal",
      signerRef,
      reason: reasonText,
    });
  } else {
    await invalidateStaleExportRequests(petitionId, "Signer withdrew before submission");
  }

  await recomputePetitionTargetStatus(petitionId);
  const refreshed = await db.execute({ sql: "SELECT * FROM clarion_petition_signatures WHERE id = ?", args: [sigId] });
  return buildReceiptView(refreshed.rows[0] as Record<string, unknown>);
}

export async function reconsentSignerReceipt(
  signerRef: string,
  input: {receiptCode:string;versionId:string;versionHash:string;consentAssent:boolean;consentDisclosure:boolean},
): Promise<SignerReceiptView> {
  await ensureSchemaReady();
  const row = await verifySignerReceiptAccess(signerRef, input.receiptCode);
  if(row.signature_state!=="superseded_reconsent_required"||row.submitted_in_package_id||!input.consentAssent||!input.consentDisclosure) throw new PetitionError("reconsent_not_allowed","Review and explicitly consent to the new version.",409);
  const sigId=String(row.id);
  const petitionId = String(row.petition_id);

  const petRes = await db.execute({
    sql: "SELECT current_version_id, current_version_number, authority_name, authority_office, status,eligibility_mode,eligibility_area_code FROM clarion_petitions WHERE id = ?",
    args: [petitionId],
  });
  const pet = petRes.rows[0];
  if (!pet) throw new PetitionError("not_found", "Petition not found.", 404);
  const verRes = await db.execute({
    sql: "SELECT content_hash, required_fields_json FROM clarion_petition_versions WHERE id = ?",
    args: [String(pet.current_version_id)],
  });
  const ver=verRes.rows[0];
  if(!["collecting","target_reached"].includes(String(pet.status))||input.versionId!==String(pet.current_version_id)||input.versionHash!==String(ver?.content_hash)) throw new PetitionError("version_changed","Petition changed or is no longer collecting.",409);
  const recipientSnapshot = pet.authority_name
    ? `${String(pet.authority_name)}${pet.authority_office ? ` — ${String(pet.authority_office)}` : ""}`
    : "Unresolved authority";

  if(pet.eligibility_mode==="area_restricted"&&!matchesGeographicEligibility(String(pet.eligibility_area_code),{districtCode:String(row.address_district_code),districtName:String(row.address_district_name),municipalityCode:row.address_municipality_code?String(row.address_municipality_code):null,municipalityName:row.address_municipality_name?String(row.address_municipality_name):null}).eligible) throw new PetitionError("ineligible_area","Your saved address is outside the petition area.",400);
  const nextState: SignatureState =
    Number(row.duplicate_flag) === 1 || Number(row.assisted_verification) === 1 ? "pending_review" : "eligible";

  await executeBatch([{
    sql: `UPDATE clarion_petition_signatures
          SET version_id = ?, version_number = ?, consent_recipient = ?, consent_text_hash = ?,
              consent_scope_json = ?, signature_state = ?, eligible_at = COALESCE(eligible_at, datetime('now')),
              updated_at = datetime('now')
          WHERE id = ? AND signature_state='superseded_reconsent_required' AND submitted_in_package_id IS NULL`,
    args: [
      String(pet.current_version_id),
      Number(pet.current_version_number),
      recipientSnapshot,
      String(ver?.content_hash ?? ""),
      String(ver?.required_fields_json ?? row.consent_scope_json),
      nextState,
      sigId,
    ],
  },requireChangedRow,{
    sql: `INSERT INTO clarion_petition_signature_amendments (id, signature_id, petition_id, kind, post_submission, payload_json, reason, actor_type, actor_id)
          VALUES (?, ?, ?, 'reconsent', 0, ?, 'Signer explicitly re-consented to updated petition version/recipient.', 'signer', ?)`,
    args: [makeId("pamd"), sigId, petitionId, JSON.stringify({ previousVersionId:row.version_id,previousVersionHash:row.consent_text_hash,previousRecipient:row.consent_recipient,previousScope:safeJsonParse(row.consent_scope_json,[]),versionNumber:Number(pet.current_version_number),versionId:input.versionId,versionHash:input.versionHash,recipient:recipientSnapshot,consentAssent:true,consentDisclosure:true }), signerRef],
  }]);

  await recomputePetitionTargetStatus(petitionId);
  const refreshed = await db.execute({ sql: "SELECT * FROM clarion_petition_signatures WHERE id = ?", args: [sigId] });
  return buildReceiptView(refreshed.rows[0] as Record<string, unknown>);
}

export async function appealSignerReceipt(
  signerRef: string,
  input: { receiptCode: string; reason: string },
): Promise<{ reviewId: string; receipt: SignerReceiptView }> {
  await ensureSchemaReady();
  const row = await verifySignerReceiptAccess(signerRef, input.receiptCode);
  const sigId = String(row.id);
  const petitionId = String(row.petition_id);
  const reviewId = makeId("prev");

  await db.execute({
    sql: `INSERT INTO clarion_petition_reviews (id, petition_id, signature_id, kind, status, reason)
          VALUES (?, ?, ?, 'appeal', 'pending', ?)`,
    args: [reviewId, petitionId, sigId, input.reason.trim()],
  });
  await db.execute({
    sql: `INSERT INTO clarion_petition_signature_amendments (id, signature_id, petition_id, kind, post_submission, payload_json, reason, actor_type, actor_id)
          VALUES (?, ?, ?, 'appeal', 0, '{}', ?, 'signer', ?)`,
    args: [makeId("pamd"), sigId, petitionId, input.reason.trim(), signerRef],
  });

  const refreshed = await db.execute({ sql: "SELECT * FROM clarion_petition_signatures WHERE id = ?", args: [sigId] });
  return { reviewId, receipt: await buildReceiptView(refreshed.rows[0] as Record<string, unknown>) };
}

// ── Restricted Register, Packages & Exports ─────────────────────────────────

export async function getRestrictedRegister(
  petitionId: string,
  actor: { userId: string; role: string },
  purpose: string,
  ipHash?: string | null,
): Promise<{ signers: RestrictedSignerRow[]; total: number }> {
  await ensureSchemaReady();
  await assertNotEmergencyStopped();
  await requireOrganizerOrAdmin(petitionId, actor, { requireRegisterAccess: true });
  await assertRegisterRetained(petitionId);

  await addPetitionAudit({
    petitionId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "register_viewed",
    targetType: "register",
    targetId: petitionId,
    purpose: purpose.trim() || "Authorized organizer inspection",
    ipHash,
  });

  const res = await db.execute({
    sql: "SELECT * FROM clarion_petition_signatures WHERE petition_id = ? AND signature_state='eligible' AND consent_assent=1 AND consent_disclosure=1 ORDER BY created_at ASC",
    args: [petitionId],
  });

  const signers: RestrictedSignerRow[] = res.rows.map((s) => {
    const scope=new Set(safeJsonParse<PetitionRequiredField[]>(s.consent_scope_json,[]));
    const address: StructuredUgandaAddress = {
      districtCode: String(s.address_district_code),
      districtName: String(s.address_district_name),
      municipalityCode: scope.has("municipality") && s.address_municipality_code ? String(s.address_municipality_code) : null,
      municipalityName: scope.has("municipality") && s.address_municipality_name ? String(s.address_municipality_name) : null,
      ward: scope.has("ward") && s.address_ward ? String(s.address_ward) : null,
      village: scope.has("village") && s.address_village ? String(s.address_village) : null,
      landmark: scope.has("landmark") && s.address_landmark ? String(s.address_landmark) : null,
      streetAddress: null,
    };
    return {
      signatureId: String(s.id),
      signerRef: String(s.signer_ref),
      versionNumber: Number(s.version_number),
      legalName: String(s.legal_name),
      formattedAddress: formatUgandaAddress(address),
      address,
      phoneMasked: scope.has("phone") ? maskPhone(String(s.phone_e164)) : "Not disclosed",
      phoneStatus: String(s.phone_status) as RestrictedSignerRow["phoneStatus"],
      identityStatus: String(s.identity_status) as RestrictedSignerRow["identityStatus"],
      residencyStatus: String(s.residency_status) as RestrictedSignerRow["residencyStatus"],
      signatureState: String(s.signature_state) as SignatureState,
      duplicateFlag: Number(s.duplicate_flag) === 1,
      duplicateReason: null,
      assistedVerification: Number(s.assisted_verification) === 1,
      assistedNote: null,
      consentAssent: Number(s.consent_assent) === 1,
      consentDisclosure: Number(s.consent_disclosure) === 1,
      consentRecipient: String(s.consent_recipient),
      signedAt: String(s.created_at),
      withdrawnAt: s.withdrawn_at ? String(s.withdrawn_at) : null,
    };
  });

  return { signers, total: signers.length };
}

export async function createRestrictedPackageSnapshot(
  petitionId: string,
  actor: { userId: string; role: string },
  opts: { purpose?: string; ipHash?: string | null },
): Promise<PetitionPackageView> {
  await ensureSchemaReady();
  await assertNotEmergencyStopped();
  await requireOrganizerOrAdmin(petitionId, actor, { requireRegisterAccess: true });

  const petition = await getPetitionBySlugOrId(petitionId, actor);
  requireLiveOperations(petition.environment);
  const isPracticeSample = petition.environment === "practice";
  const packageId = makeId("ppkg");
  const packageCode = `CLR-PKG-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

  const eligibleSigners = (
    await getRestrictedRegister(petitionId, actor, opts.purpose || "Prepare restricted submission package snapshot", opts.ipHash)
  ).signers.filter((s) => s.signatureState === "eligible" && s.versionNumber === petition.currentVersionNumber);

  const amendRes = await db.execute({
    sql: `SELECT a.kind, a.post_submission, a.reason, a.created_at, s.signer_ref
          FROM clarion_petition_signature_amendments a
          JOIN clarion_petition_signatures s ON s.id = a.signature_id
          WHERE a.petition_id = ? ORDER BY a.created_at ASC`,
    args: [petitionId],
  });
  const manifest = {
    petition: { ...await getPetitionBySlugOrId(petitionId, null), timeline: petition.timeline.filter((t) => t.visibility === "public") },
    signers: eligibleSigners,
    amendmentManifest: amendRes.rows.map((a) => ({
      signerRef: String(a.signer_ref),
      kind: String(a.kind),
      postSubmission: Number(a.post_submission) === 1,
      reason: null,
      createdAt: String(a.created_at),
    })),
    petitionId,
    versionId: petition.currentVersionId,
    versionNumber: petition.currentVersionNumber,
    versionHash: petition.currentVersionHash,
    packageKind: "restricted_register" as const,
    isPracticeSample,
    eligibleSignerRefs: eligibleSigners.map((s) => s.signerRef),
    amendmentsCount: amendRes.rows.length,
  };
  const integritySha256 = sha256Hex(JSON.stringify(manifest));

  await db.execute({
    sql: `INSERT INTO clarion_petition_packages (
            id, petition_id, version_id, version_number, environment, package_kind, package_code,
            is_practice_sample, legal_format_profile_id, legal_format_confirmed,
            eligible_count, pending_count, withdrawn_count, integrity_sha256, manifest_json, generated_by_user_id
          ) VALUES (?, ?, ?, ?, ?, 'restricted_register', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      packageId,
      petitionId,
      petition.currentVersionId,
      petition.currentVersionNumber,
      petition.environment,
      packageCode,
      isPracticeSample ? 1 : 0,
      petition.legalFormatProfile.id,
      petition.legalFormatProfile.confirmationStatus === "confirmed" ? 1 : 0,
      petition.counts.eligible,
      petition.counts.pendingReview,
      petition.counts.withdrawn,
      integritySha256,
      JSON.stringify(manifest),
      actor.userId,
    ],
  });

  await addPetitionAudit({
    petitionId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "restricted_package_generated",
    targetType: "package",
    targetId: packageId,
    purpose: opts.purpose?.trim() || "Submission package snapshot prepared for independent approval",
    ipHash: opts.ipHash,
  });

  return {
    id: packageId,
    petitionId,
    versionId: petition.currentVersionId,
    versionNumber: petition.currentVersionNumber,
    environment: petition.environment,
    packageKind: "restricted_register",
    packageCode,
    isPracticeSample,
    legalFormatProfileId: petition.legalFormatProfile.id,
    legalFormatConfirmed: petition.legalFormatProfile.confirmationStatus === "confirmed",
    eligibleCount: petition.counts.eligible,
    pendingCount: petition.counts.pendingReview,
    withdrawnCount: petition.counts.withdrawn,
    integritySha256,
    generatedAt: new Date().toISOString(),
  };
}

export async function createPetitionPackage(
  petitionId: string,
  actor: { userId: string; role: string } | null,
  input: { packageKind: "public_summary" | "restricted_register"; purpose?: string },
  ipHash?: string | null,
): Promise<{ pkg: PetitionPackageView; downloadPath: string }> {
  await ensureSchemaReady();
  const config = await getClarionPetitionsConfig();

  if (input.packageKind === "restricted_register") {
    await assertNotEmergencyStopped();
    if (!actor) throw new PetitionError("auth_required", "Authentication required for restricted register export.", 401);
    await requireOrganizerOrAdmin(petitionId, actor, { requireRegisterAccess: true });
    await ensureGovernanceSchemaReady();
    throw new PetitionError(
      "two_person_approval_required",
      "Restricted signer register exports require two-person approval. Submit an export request for independent reviewer approval first.",
      403,
    );
  }

  const petition = await getPetitionBySlugOrId(petitionId, actor);
  requireLiveOperations(petition.environment);
  const isPracticeSample = petition.environment === "practice";
  const packageId = makeId("ppkg");
  const packageCode = `CLR-PKG-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

  const eligibleSigners: RestrictedSignerRow[] = [];

  const amendRes = await db.execute({
    sql: `SELECT a.kind, a.post_submission, a.reason, a.created_at, s.signer_ref
          FROM clarion_petition_signature_amendments a
          JOIN clarion_petition_signatures s ON s.id = a.signature_id
          WHERE a.petition_id = ? ORDER BY a.created_at ASC`,
    args: [petitionId],
  });
  const manifest = {
    petition:{...await getPetitionBySlugOrId(petitionId,null),timeline:petition.timeline.filter(t=>t.visibility==="public")},
    signers:eligibleSigners,
    amendmentManifest: [],
    petitionId,
    versionId: petition.currentVersionId,
    versionNumber: petition.currentVersionNumber,
    versionHash: petition.currentVersionHash,
    packageKind: input.packageKind,
    isPracticeSample,
    eligibleSignerRefs: eligibleSigners.map((s) => s.signerRef),
    amendmentsCount: amendRes.rows.length,
  };
  const integritySha256 = sha256Hex(JSON.stringify(manifest));

  await db.execute({
    sql: `INSERT INTO clarion_petition_packages (
            id, petition_id, version_id, version_number, environment, package_kind, package_code,
            is_practice_sample, legal_format_profile_id, legal_format_confirmed,
            eligible_count, pending_count, withdrawn_count, integrity_sha256, manifest_json, generated_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      packageId,
      petitionId,
      petition.currentVersionId,
      petition.currentVersionNumber,
      petition.environment,
      input.packageKind,
      packageCode,
      isPracticeSample ? 1 : 0,
      petition.legalFormatProfile.id,
      petition.legalFormatProfile.confirmationStatus === "confirmed" ? 1 : 0,
      petition.counts.eligible,
      petition.counts.pendingReview,
      petition.counts.withdrawn,
      integritySha256,
      JSON.stringify(manifest),
      actor?.userId ?? "public",
    ],
  });

  await addPetitionAudit({
    petitionId,
    actorUserId: actor?.userId ?? null,
    actorRole: actor?.role ?? "public",
    action: "public_pdf_generated",
    targetType: "package",
    targetId: packageId,
    purpose: input.purpose?.trim() || "Public summary download",
    ipHash,
  });

  const exp = Date.now() + config.registerExportTtlMinutes * 60 * 1000;
  const downloadToken = signDownloadToken({
    packageId,
    packageKind: input.packageKind,
    actorId: actor?.userId ?? "public",
    exp,
  });

  const pkg: PetitionPackageView = {
    id: packageId,
    petitionId,
    versionId: petition.currentVersionId,
    versionNumber: petition.currentVersionNumber,
    environment: petition.environment,
    packageKind: input.packageKind,
    packageCode,
    isPracticeSample,
    legalFormatProfileId: petition.legalFormatProfile.id,
    legalFormatConfirmed: petition.legalFormatProfile.confirmationStatus === "confirmed",
    eligibleCount: petition.counts.eligible,
    pendingCount: petition.counts.pendingReview,
    withdrawnCount: petition.counts.withdrawn,
    integritySha256,
    generatedAt: new Date().toISOString(),
    downloadToken,
    downloadExpiresAt: new Date(exp).toISOString(),
  };

  return {
    pkg,
    downloadPath: `/v1/clarion/petitions/packages/${encodeURIComponent(packageId)}/download?token=${encodeURIComponent(downloadToken)}`,
  };
}

export async function renderPackagePdfByToken(
  packageId: string,
  token: string,
  ipHash?: string | null,
 actor?:{userId:string;role:string}|null,
): Promise<{ bytes: Uint8Array; filename: string; packageKind: "public_summary" | "restricted_register" }> {
  await ensureSchemaReady();
  const verified = verifyDownloadToken(token);
  if (!verified || verified.packageId !== packageId) {
    throw new PetitionError("invalid_or_expired_token", "Download link is invalid or has expired. Generate a fresh export.", 403);
  }

  const pkgRes = await db.execute({
    sql: "SELECT * FROM clarion_petition_packages WHERE id = ? LIMIT 1",
    args: [packageId],
  });
  const pkg = pkgRes.rows[0] as Record<string, unknown> | undefined;
  if (!pkg) throw new PetitionError("not_found", "Package not found.", 404);

  const petitionId = String(pkg.petition_id);
  const packageKind = String(pkg.package_kind) as "public_summary" | "restricted_register";
  if (verified.packageKind !== packageKind) {
    throw new PetitionError("forbidden", "Token scope mismatch.", 403);
  }

  if(packageKind==="restricted_register"){
    await assertNotEmergencyStopped();
    await assertRegisterRetained(petitionId);
    const config = await getClarionPetitionsConfig();
    await ensureGovernanceSchemaReady();
    if (verified.tokenEpoch !== config.restrictedTokenEpoch) {
      throw new PetitionError("token_revoked", "This restricted download link has been revoked.", 403);
    }
    if(!actor||actor.userId!==verified.actorId||actor.userId!==String(pkg.generated_by_user_id)) throw new PetitionError("forbidden","Sign in as the authorized exporting account.",403);
    await requireOrganizerOrAdmin(petitionId,actor,{requireRegisterAccess:true});
    if (!verified.exportRequestId) {
      throw new PetitionError("two_person_approval_required", "Restricted register download requires an independently approved export request.", 403);
    }
    await validateApprovedExportForDownload({
      exportRequestId: verified.exportRequestId,
      packageId,
      actorUserId: actor.userId,
      countDownload: false,
    });
  }
  await getPetitionBySlugOrId(petitionId,actor);
  const manifestText=String(pkg.manifest_json);
  if(sha256Hex(manifestText)!==String(pkg.integrity_sha256)) throw new PetitionError("package_integrity_failed","Export integrity failed.",409);
  const manifest=JSON.parse(manifestText) as {petition:PublicPetitionView;signers:RestrictedSignerRow[];amendmentManifest:Parameters<typeof generateRestrictedRegisterPdf>[0]["amendmentManifest"]};
  if(!manifest.petition||!Array.isArray(manifest.signers)) throw new PetitionError("obsolete_package","Generate a new immutable export.",409);
  const petition=manifest.petition;

  const auditDownload = () => addPetitionAudit({
    petitionId,
    actorUserId: verified.actorId === "public" ? null : verified.actorId,
    actorRole: verified.actorId === "public" ? "public" : "authorized",
    action: "package_pdf_downloaded",
    targetType: "package",
    targetId: packageId,
    purpose: `PDF download (${packageKind})`,
    ipHash,
  });

  if (packageKind === "public_summary") {
    const bytes = generatePublicPetitionPdf({
      packageCode: String(pkg.package_code),
      isPracticeSample: Number(pkg.is_practice_sample) === 1,
      generatedAt: String(pkg.generated_at),
      integritySha256: String(pkg.integrity_sha256),
      title: petition.title,
      category: petition.category,
      statusLabel: petition.statusLabel,
      summary: petition.summary,
      requestedAction: petition.requestedAction,
      authorityName: petition.authorityName,
      authorityOffice: petition.authorityOffice,
      authorityStatus: petition.authorityStatus,
      affectedAreaLabel: petition.affectedAreaLabel,
      eligibilityDescription: petition.eligibilityDescription,
      versionNumber: Number(pkg.version_number),
      versionHash: petition.currentVersionHash,
      targetSignatures: petition.targetSignatures,
      counts: petition.counts,
      legalFormatProfile: petition.legalFormatProfile,
      timeline: petition.timeline.filter((t) => t.visibility === "public"),
    });
    await auditDownload();
    return { bytes, filename: `${petition.slug}-public-summary.pdf`, packageKind };
  }

  // An intervening signature or correction between package preparation and
  // consent hashing must not leave a stale register apparently approved.
  const currentSigners = (await getRestrictedRegister(petitionId, actor!, "Validate restricted export snapshot")).signers
    .filter((signer) => signer.signatureState === "eligible" && signer.versionNumber === Number(pkg.version_number));
  if (JSON.stringify(manifest.signers) !== JSON.stringify(currentSigners)) {
    throw new PetitionError("stale_package", "Signer details or eligibility changed. Request a fresh export.", 409);
  }
  await validateApprovedExportForDownload({
    exportRequestId: verified.exportRequestId!,
    packageId,
    actorUserId: actor!.userId,
  });
  const bytes = generateRestrictedRegisterPdf({
    packageCode: String(pkg.package_code),
    isPracticeSample: Number(pkg.is_practice_sample) === 1,
    generatedAt: String(pkg.generated_at),
    integritySha256: String(pkg.integrity_sha256),
    title: petition.title,
    requestedAction: petition.requestedAction,
    authorityName: petition.authorityName,
    authorityOffice: petition.authorityOffice,
    authorityStatus: petition.authorityStatus,
    affectedAreaLabel: petition.affectedAreaLabel,
    versionNumber: Number(pkg.version_number),
    versionHash: petition.currentVersionHash,
    legalFormatProfile: petition.legalFormatProfile,
    signers:manifest.signers,
    amendmentManifest:manifest.amendmentManifest,
  });
  await auditDownload();
  return { bytes, filename: `${petition.slug}-restricted-register.pdf`, packageKind };
}

export async function listPetitionPackages(
  petitionId: string,
  actor: { userId: string; role: string },
): Promise<PetitionPackageView[]> {
  await ensureSchemaReady();
  await requireOrganizerOrAdmin(petitionId, actor, { allowAcceptedBackup: true });
  const res = await db.execute({
    sql: "SELECT * FROM clarion_petition_packages WHERE petition_id = ? ORDER BY generated_at DESC LIMIT 30",
    args: [petitionId],
  });
  return res.rows.map((p) => ({
    id: String(p.id),
    petitionId,
    versionId: String(p.version_id),
    versionNumber: Number(p.version_number),
    environment: String(p.environment) as PetitionEnvironment,
    packageKind: String(p.package_kind) as PetitionPackageView["packageKind"],
    packageCode: String(p.package_code),
    isPracticeSample: Number(p.is_practice_sample) === 1,
    legalFormatProfileId: String(p.legal_format_profile_id),
    legalFormatConfirmed: Number(p.legal_format_confirmed) === 1,
    eligibleCount: Number(p.eligible_count),
    pendingCount: Number(p.pending_count),
    withdrawnCount: Number(p.withdrawn_count),
    integritySha256: String(p.integrity_sha256),
    generatedAt: String(p.generated_at),
  }));
}

// ── Submission, Acknowledgment, Redirection & Outcome ───────────────────────

export async function recordPetitionSubmission(
  petitionId: string,
  actor: { userId: string; role: string },
  input: {
    packageId: string;
    recipientAuthorityName: string;
    recipientOffice?: string | null;
    channel: SubmissionChannel;
    submittedAt?: string;
    provenanceNote?: string | null;
    followUpAt?: string | null;
  },
): Promise<{ submission: PetitionSubmissionView; petition: PublicPetitionView }> {
  await ensureSchemaReady();
  await assertNotEmergencyStopped();
  const row = await requireOrganizerOrAdmin(petitionId, actor, { requireRegisterAccess: true });
  const pkgRes = await db.execute({
    sql: "SELECT * FROM clarion_petition_packages WHERE id = ? AND petition_id = ? LIMIT 1",
    args: [input.packageId, petitionId],
  });
  const pkg = pkgRes.rows[0];
  if (!pkg) throw new PetitionError("package_not_found", "Submission package not found for this petition.", 404);
  if (String(pkg.package_kind) !== "restricted_register") {
    throw new PetitionError("invalid_package", "A submission must reference a generated restricted register package.", 400);
  }
  if (String(row.environment) === "practice" && input.channel !== "practice_simulation") {
    throw new PetitionError(
      "practice_only_simulation",
      "Practice petitions may only record simulated submissions (practice_simulation) and must never be sent to real authorities.",
      400,
    );
  }

  await assertRegisterRetained(petitionId);
  if(!["closed","ready"].includes(String(row.status))) throw new PetitionError("submission_not_ready","Close and prepare the petition first.",409);
  if(String(pkg.version_id)!==String(row.current_version_id)||input.recipientAuthorityName.trim()!==String(row.authority_name)||(input.recipientOffice?.trim()||null)!==(row.authority_office||null)) throw new PetitionError("stale_package","Generate a register matching the consented version and authority.",409);
  if(row.environment==="live"&&(row.authority_status!=="verified"||Number(pkg.legal_format_confirmed)!==1||input.channel==="practice_simulation")) throw new PetitionError("authority_unconfirmed","Live submission requires verified acceptance.",403);
  const manifestText=String(pkg.manifest_json);if(sha256Hex(manifestText)!==String(pkg.integrity_sha256)) throw new PetitionError("package_integrity_failed","Export integrity failed.",409);
  const manifest=JSON.parse(manifestText) as {signers:RestrictedSignerRow[]};
  const current=(await getRestrictedRegister(petitionId,actor,"Validate exact submission snapshot")).signers.filter(s=>s.signatureState==="eligible"&&s.versionNumber===Number(row.current_version_number));
  if(JSON.stringify(manifest.signers)!==JSON.stringify(current)) throw new PetitionError("stale_package","Signer details or eligibility changed. Generate a fresh export.",409);
  // Preparing a snapshot is not authorization to disclose it through handover.
  await ensureGovernanceSchemaReady();
  const approval = await db.execute({
    sql: "SELECT id FROM clarion_petition_export_requests WHERE petition_id = ? AND package_id = ? AND requested_by_user_id = ? AND status = 'approved' LIMIT 1",
    args: [petitionId, input.packageId, actor.userId],
  });
  if (!approval.rows[0]) throw new PetitionError("two_person_approval_required", "Formal handover requires an active independent approval for this exact register and requester.", 403);
  await validateApprovedExportForDownload({
    exportRequestId: String(approval.rows[0].id),
    packageId: input.packageId,
    actorUserId: actor.userId,
    countDownload: false,
  });
  const subId=makeId("psub");
  const submittedAt = input.submittedAt || new Date().toISOString();
  await assertNotEmergencyStopped();
  try {
    await executeBatch([{
      sql: `INSERT INTO clarion_petition_submissions (
              id, petition_id, package_id, version_id, recipient_authority_name, recipient_office,
              channel, submitted_at, submitted_by_user_id, provenance_note, follow_up_at
            ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE EXISTS (
              SELECT 1 FROM clarion_petition_export_requests
              WHERE id = ? AND status = 'approved' AND julianday(expires_at) > julianday('now')
            ) AND EXISTS (
              SELECT 1 FROM clarion_petitions
              WHERE id = ? AND current_version_id = ? AND status IN ('closed','ready')
            )`,
      args: [
        subId,
        petitionId,
        input.packageId,
        String(pkg.version_id),
        input.recipientAuthorityName.trim(),
        input.recipientOffice?.trim() || null,
        input.channel,
        submittedAt,
        actor.userId,
        input.provenanceNote?.trim() || null,
        input.followUpAt ?? null,
        String(approval.rows[0].id),
        petitionId,
        String(pkg.version_id),
      ],
    }, requireChangedRow, {
      // Stamp eligible signatures included in this immutable package in the same transaction.
      sql: `UPDATE clarion_petition_signatures
            SET submitted_in_package_id = COALESCE(submitted_in_package_id, ?), updated_at = datetime('now')
            WHERE petition_id = ? AND version_id=? AND signature_state='eligible' AND signer_ref IN (SELECT value FROM json_each(?))`,
      args: [input.packageId,petitionId,String(pkg.version_id),JSON.stringify(manifest.signers.map(s=>s.signerRef))],
    }, {
      sql: "UPDATE clarion_petitions SET status = 'submitted', follow_up_at = COALESCE(?, follow_up_at), updated_at = datetime('now') WHERE id = ?",
      args: [input.followUpAt ?? null, petitionId],
    }, requireChangedRow]);
  } catch (error) {
    if (String(error).includes("abort_atomic_write") || String(error).includes("JSON path")) {
      throw new PetitionError("submission_changed", "Register approval or petition state changed before handover. Review and retry.", 409);
    }
    throw error;
  }

  await addTimelineEvent({
    petitionId,
    eventType: "submitted",
    title: "Petition package submitted (awaiting acknowledgment)",
    body: `Package ${pkg.package_code} submitted to ${input.recipientAuthorityName.trim()} via ${input.channel}. Submission is NOT proof of acknowledgment.`,
    actorRole: actor.role === "admin" ? "admin" : "organizer",
  });

  await addPetitionAudit({
    petitionId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "submission_recorded",
    targetType: "submission",
    targetId: subId,
    purpose: `Recorded submission of package ${pkg.package_code}`,
  });

  const petition = await getPetitionBySlugOrId(petitionId, actor);
  const submission = petition.submissions.find((s) => s.id === subId)!;
  return { submission, petition };
}

export async function recordSubmissionAcknowledgment(
  petitionId: string,
  submissionId: string,
  actor: { userId: string; role: string },
  input: {
    proofType: AcknowledgmentProofType;
    reference: string;
    note?: string | null;
    acknowledgedAt?: string;
  },
): Promise<{ submission: PetitionSubmissionView; petition: PublicPetitionView }> {
  await ensureSchemaReady();
  await requireOrganizerOrAdmin(petitionId, actor, { allowAcceptedBackup: true });

  const allowedProofs = new Set<AcknowledgmentProofType>(["stamped_copy", "case_reference", "official_reply"]);
  if (!allowedProofs.has(input.proofType)) {
    throw new PetitionError(
      "invalid_proof",
      "Acknowledgment requires credible office proof: a stamped copy, case reference number, or official reply identifying the petition. Sending an email alone is not acknowledgment.",
      400,
    );
  }
  if (!input.reference.trim() || input.reference.trim().length < 3) {
    throw new PetitionError("missing_reference", "Provide the stamp detail, case number, or official reply reference.", 400);
  }

  const subRes = await db.execute({
    sql: "SELECT id FROM clarion_petition_submissions WHERE id = ? AND petition_id = ? LIMIT 1",
    args: [submissionId, petitionId],
  });
  if (!subRes.rows[0]) throw new PetitionError("not_found", "Submission record not found.", 404);

  const ackAt = input.acknowledgedAt || new Date().toISOString();
  await db.execute({
    sql: `UPDATE clarion_petition_submissions
          SET acknowledgment_status = 'acknowledged', acknowledgment_proof_type = ?,
              acknowledgment_reference = ?, acknowledgment_note = ?, acknowledged_at = ?
          WHERE id = ?`,
    args: [input.proofType, input.reference.trim(), input.note?.trim() || null, ackAt, submissionId],
  });

  await db.execute({
    sql: "UPDATE clarion_petitions SET status = 'acknowledged', updated_at = datetime('now') WHERE id = ?",
    args: [petitionId],
  });

  await addTimelineEvent({
    petitionId,
    eventType: "acknowledged",
    title: "Authority acknowledgment recorded",
    body:"Authority acknowledgment confirms receipt only, not agreement to act. The proof reference is restricted.",
    actorRole: actor.role === "admin" ? "admin" : "organizer",
  });

  const petition = await getPetitionBySlugOrId(petitionId, actor);
  const submission = petition.submissions.find((s) => s.id === submissionId)!;
  return { submission, petition };
}

export async function recordSubmissionRedirection(
  petitionId: string,
  submissionId: string,
  actor: { userId: string; role: string },
  input: { redirectedToAuthority: string; redirectedToOffice?: string | null; note?: string | null },
): Promise<{ submission: PetitionSubmissionView; petition: PublicPetitionView; invalidatedConsents: number }> {
  await ensureSchemaReady();
  await requireOrganizerOrAdmin(petitionId, actor, { allowAcceptedBackup: true });

  const subRes = await db.execute({
    sql: "SELECT id FROM clarion_petition_submissions WHERE id = ? AND petition_id = ? LIMIT 1",
    args: [submissionId, petitionId],
  });
  if (!subRes.rows[0]) throw new PetitionError("not_found", "Submission record not found.", 404);

  await db.execute({
    sql: `UPDATE clarion_petition_submissions
          SET acknowledgment_status = 'redirected',
              redirected_to_authority = ?, redirected_to_office = ?,
              redirection_requires_reconsent = 1, redirection_reconsent_completed = 0,
              acknowledgment_note = COALESCE(?, acknowledgment_note)
          WHERE id = ?`,
    args: [input.redirectedToAuthority.trim(), input.redirectedToOffice?.trim() || null, input.note?.trim() || null, submissionId],
  });

  // Preserve original submission, update petition route to redirected, and require renewed consent before any transfer!
  await db.execute({
    sql: `UPDATE clarion_petitions
          SET status = 'redirected', updated_at = datetime('now')
          WHERE id = ?`,
    args: [petitionId],
  });

  const upd = await db.execute({
    sql: `UPDATE clarion_petition_signatures
          SET signature_state = 'superseded_reconsent_required', updated_at = datetime('now')
          WHERE petition_id = ? AND signature_state = 'eligible' AND submitted_in_package_id IS NULL`,
    args: [petitionId],
  });

  await addTimelineEvent({
    petitionId,
    eventType: "redirected",
    title: "Petition redirected — renewed consent required",
    body: `Original submission preserved. Redirected to ${input.redirectedToAuthority.trim()}${input.redirectedToOffice ? ` (${input.redirectedToOffice.trim()})` : ""}. Private signer details will NOT be transferred automatically. The new recipient requires fresh explicit consent.`,
    actorRole: actor.role === "admin" ? "admin" : "organizer",
  });

  await scheduleRetention(petitionId);
  const petition = await getPetitionBySlugOrId(petitionId, actor);
  const submission = petition.submissions.find((s) => s.id === submissionId)!;
  return { submission, petition, invalidatedConsents: upd.rowsAffected };
}

export async function recordSubmissionOutcome(
  petitionId: string,
  submissionId: string,
  actor: { userId: string; role: string },
  input: { outcomeStatus: PetitionOutcomeStatus; responseSummary: string; followUpAt?: string | null },
): Promise<{ submission: PetitionSubmissionView; petition: PublicPetitionView }> {
  await ensureSchemaReady();
  await requireOrganizerOrAdmin(petitionId, actor, { allowAcceptedBackup: true });

  const subRes = await db.execute({
    sql: "SELECT id FROM clarion_petition_submissions WHERE id = ? AND petition_id = ? LIMIT 1",
    args: [submissionId, petitionId],
  });
  if (!subRes.rows[0]) throw new PetitionError("not_found", "Submission record not found.", 404);

  await db.execute({
    sql: `UPDATE clarion_petition_submissions
          SET response_summary = ?, outcome_status = ?, follow_up_at = COALESCE(?, follow_up_at)
          WHERE id = ?`,
    args: [input.responseSummary.trim(), input.outcomeStatus, input.followUpAt ?? null, submissionId],
  });

  await db.execute({
    sql: `UPDATE clarion_petitions
          SET status = ?, outcome_summary = ?, follow_up_at = COALESCE(?, follow_up_at), updated_at = datetime('now')
          WHERE id = ?`,
    args: [input.outcomeStatus, input.responseSummary.trim(), input.followUpAt ?? null, petitionId],
  });

  await addTimelineEvent({
    petitionId,
    eventType: `outcome_${input.outcomeStatus}`,
    title: `Authority response recorded — ${PETITION_STATUS_LABELS[input.outcomeStatus]}`,
    body: input.responseSummary.trim(),
    actorRole: actor.role === "admin" ? "admin" : "organizer",
  });

  await scheduleRetention(petitionId);
  const petition = await getPetitionBySlugOrId(petitionId, actor);
  const submission = petition.submissions.find((s) => s.id === submissionId)!;
  return { submission, petition };
}

// ── Admin Queues, Backup Register Approval & Audit ──────────────────────────

export async function getAdminPetitionsStats(): Promise<{
  practicePetitions: number;
  livePetitions: number;
  pendingReviews: number;
  pendingEvidence: number;
  totalEligibleSignatures: number;
}> {
  if (!(await isPetitionsSchemaReady())) {
    return { practicePetitions: 0, livePetitions: 0, pendingReviews: 0, pendingEvidence: 0, totalEligibleSignatures: 0 };
  }
  if(await getPlatformEnvironment()==="sandbox"&&(await getClarionPetitionsConfig()).practiceEnabled) await ensurePracticePilotPetition();
  const [pRes, rRes, eRes, sRes] = await Promise.all([
    db.execute({
      sql: `SELECT
              SUM(CASE WHEN environment = 'practice' THEN 1 ELSE 0 END) AS practice_count,
              SUM(CASE WHEN environment = 'live' THEN 1 ELSE 0 END) AS live_count
            FROM clarion_petitions`,
      args: [],
    }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clarion_petition_reviews WHERE status = 'pending'", args: [] }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clarion_petition_evidence WHERE moderation_status = 'pending'", args: [] }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clarion_petition_signatures WHERE signature_state = 'eligible'", args: [] }),
  ]);
  return {
    practicePetitions: Number(pRes.rows[0]?.practice_count ?? 0),
    livePetitions: Number(pRes.rows[0]?.live_count ?? 0),
    pendingReviews: Number(rRes.rows[0]?.c ?? 0),
    pendingEvidence: Number(eRes.rows[0]?.c ?? 0),
    totalEligibleSignatures: Number(sRes.rows[0]?.c ?? 0),
  };
}

export async function listAdminReviews(status?: string): Promise<PetitionReviewItemView[]> {
  await ensureSchemaReady();
  if(await getPlatformEnvironment()==="sandbox"&&(await getClarionPetitionsConfig()).practiceEnabled) await ensurePracticePilotPetition();
  const res = await db.execute({
    sql: `SELECT r.*, p.title AS petition_title, s.signer_ref, s.legal_name
          FROM clarion_petition_reviews r
          JOIN clarion_petitions p ON p.id = r.petition_id
          LEFT JOIN clarion_petition_signatures s ON s.id = r.signature_id
          ${status ? "WHERE r.status = ?" : ""}
          ORDER BY r.created_at DESC LIMIT 100`,
    args: status ? [status] : [],
  });
  return res.rows.map((r) => ({
    id: String(r.id),
    petitionId: String(r.petition_id),
    petitionTitle: String(r.petition_title),
    signatureId: r.signature_id ? String(r.signature_id) : null,
    signerRef: r.signer_ref ? String(r.signer_ref) : null,
    signerName: r.legal_name ? String(r.legal_name) : null,
    kind: String(r.kind) as PetitionReviewItemView["kind"],
    status: String(r.status) as PetitionReviewItemView["status"],
    reason: String(r.reason),
    decisionNote: r.decision_note ? String(r.decision_note) : null,
    decidedAt: r.decided_at ? String(r.decided_at) : null,
    createdAt: String(r.created_at),
  }));
}

export async function decideAdminReview(
  reviewId: string,
  adminUserId: string,
  input: { decision: "approved" | "rejected" | "more_info_needed"; note: string },
): Promise<PetitionReviewItemView> {
  await ensureSchemaReady();
  const res = await db.execute({ sql: "SELECT * FROM clarion_petition_reviews WHERE id = ? LIMIT 1", args: [reviewId] });
  const rev = res.rows[0];
  if (!rev) throw new PetitionError("not_found", "Review item not found.", 404);
  if(!["pending","more_info_needed"].includes(String(rev.status))) throw new PetitionError("review_closed","Review already decided.",409);
  const active=await db.execute({sql:"SELECT s.id FROM clarion_petition_signatures s JOIN clarion_petitions p ON p.id=s.petition_id WHERE s.id=? AND s.signature_state='pending_review' AND s.version_id=p.current_version_id AND p.status IN ('collecting','target_reached')",args:[String(rev.signature_id)]});
  if(!active.rows.length) throw new PetitionError("stale_review","This review does not match an active signature.",409);
  if(input.decision==="approved"){
    const dup=await db.execute({sql:`SELECT s.id FROM clarion_petition_signatures s JOIN clarion_petition_signatures current ON current.id=? WHERE s.id!=current.id AND s.petition_id=current.petition_id AND s.version_id=current.version_id AND s.signature_state='eligible' AND ((current.user_id IS NOT NULL AND s.user_id=current.user_id) OR (s.phone_hash=current.phone_hash AND lower(trim(s.legal_name))=lower(trim(current.legal_name))))`,args:[String(rev.signature_id)]});
    if(dup.rows.length) throw new PetitionError("duplicate_signer","An eligible signature already exists for this person.",409);
  }

  const petitionId = String(rev.petition_id);
  const sigId = rev.signature_id ? String(rev.signature_id) : null;

  await db.execute({
    sql: `UPDATE clarion_petition_reviews
          SET status = ?, decision_note = ?, decided_by_user_id = ?, decided_at = datetime('now')
          WHERE id = ?`,
    args: [input.decision, input.note.trim(), adminUserId, reviewId],
  });

  if (sigId) {
    if (input.decision === "approved") {
      await db.execute({
        sql: `UPDATE clarion_petition_signatures
              SET signature_state = 'eligible', residency_status = 'self_declared',
                  eligible_at = COALESCE(eligible_at, datetime('now')), updated_at = datetime('now')
              WHERE id = ?`,
        args: [sigId],
      });
    } else if (input.decision === "rejected") {
      await db.execute({
        sql: "UPDATE clarion_petition_signatures SET signature_state = 'ineligible', updated_at = datetime('now') WHERE id = ?",
        args: [sigId],
      });
    }
    await recomputePetitionTargetStatus(petitionId);
  }

  await addPetitionAudit({
    petitionId,
    actorUserId: adminUserId,
    actorRole: "admin",
    action: `review_${input.decision}`,
    targetType: "review",
    targetId: reviewId,
    purpose: input.note.trim(),
  });

  const all = await listAdminReviews();
  return all.find((r) => r.id === reviewId)!;
}

export async function moderateEvidence(
  evidenceId: string,
  adminUserId: string,
  input: { moderationStatus: "approved" | "rejected" | "redacted"; note?: string },
): Promise<PetitionEvidenceView> {
  await ensureSchemaReady();
  const res = await db.execute({ sql: "SELECT * FROM clarion_petition_evidence WHERE id = ? LIMIT 1", args: [evidenceId] });
  const ev = res.rows[0];
  if (!ev) throw new PetitionError("not_found", "Evidence item not found.", 404);

  await db.execute({
    sql: `UPDATE clarion_petition_evidence
          SET privacy_reviewed = 1, moderation_status = ?, moderation_note = ?
          WHERE id = ?`,
    args: [input.moderationStatus, input.note?.trim() || null, evidenceId],
  });

  await addPetitionAudit({
    petitionId: String(ev.petition_id),
    actorUserId: adminUserId,
    actorRole: "admin",
    action: `evidence_${input.moderationStatus}`,
    targetType: "evidence",
    targetId: evidenceId,
    purpose: input.note?.trim() || null,
  });

  return {
    id: String(ev.id),
    petitionId: String(ev.petition_id),
    title: String(ev.title),
    description: ev.description ? String(ev.description) : null,
    kind: String(ev.kind) as "photo" | "document",
    publicUrl: ev.public_url ? String(ev.public_url) : null,
    privacyReviewed: true,
    moderationStatus: input.moderationStatus,
    moderationNote: input.note?.trim() || null,
    createdAt: String(ev.created_at),
  };
}

export async function setBackupRegisterApproval(
  petitionId: string,
  adminUserId: string,
  approved: boolean,
  note?: string,
): Promise<PublicPetitionView> {
  await ensureSchemaReady();
  const res = await db.execute({ sql: "SELECT * FROM clarion_petitions WHERE id = ? LIMIT 1", args: [petitionId] });
  const pet = res.rows[0];
  if (!pet) throw new PetitionError("not_found", "Petition not found.", 404);
  if (approved && String(pet.backup_organizer_status) !== "accepted") {
    throw new PetitionError("backup_not_accepted", "Backup organizer must explicitly accept their role before register access can be approved.", 409);
  }

  await db.execute({
    sql: "UPDATE clarion_petitions SET backup_register_approved = ?, updated_at = datetime('now') WHERE id = ?",
    args: [approved ? 1 : 0, petitionId],
  });

  await addTimelineEvent({
    petitionId,
    eventType: approved ? "backup_register_approved" : "backup_register_revoked",
    visibility: "organizer",
    title: approved ? "Backup organizer register access approved" : "Backup organizer register access revoked",
    body: note?.trim() || (approved ? "Access and consent verified before handover." : "Register access revoked."),
    actorRole: "admin",
  });

  await addPetitionAudit({
    petitionId,
    actorUserId: adminUserId,
    actorRole: "admin",
    action: approved ? "backup_register_approved" : "backup_register_revoked",
    targetType: "petition",
    targetId: petitionId,
    purpose: note?.trim() || null,
  });

  return getPetitionBySlugOrId(petitionId, { userId: adminUserId, role: "admin" });
}

export async function listAuditLog(petitionId?: string): Promise<PetitionAuditLogEntry[]> {
  await ensureSchemaReady();
  const res = await db.execute({
    sql: `SELECT * FROM clarion_petition_audit_log
          ${petitionId ? "WHERE petition_id = ?" : ""}
          ORDER BY created_at DESC LIMIT 100`,
    args: petitionId ? [petitionId] : [],
  });
  return res.rows.map((a) => ({
    id: String(a.id),
    petitionId: String(a.petition_id),
    actorUserId: a.actor_user_id ? String(a.actor_user_id) : null,
    actorRole: String(a.actor_role),
    action: String(a.action),
    targetType: String(a.target_type),
    targetId: a.target_id ? String(a.target_id) : null,
    purpose: a.purpose ? String(a.purpose) : null,
    createdAt: String(a.created_at),
  }));
}

// ── Signed-In User's Own Signatures ─────────────────────────────────────────

export async function listMySignedPetitions(userId: string): Promise<SignerReceiptView[]> {
  if (!(await isPetitionsSchemaReady())) return [];
  const platform = await getPlatformEnvironment();
  const env: PetitionEnvironment = platform === "live" ? "live" : "practice";
  const res = await db.execute({
    sql: `SELECT * FROM clarion_petition_signatures
          WHERE user_id = ? AND environment = ?
          ORDER BY created_at DESC LIMIT 50`,
    args: [userId, env],
  });
  const out: SignerReceiptView[] = [];
  for (const row of res.rows) {
    out.push(await buildReceiptView(row as Record<string, unknown>));
  }
  return out;
}

// ── Scheduled Sweep: Delivery & Missed Handover Reminders ───────────────────

export async function sweepClarionPetitions(): Promise<{ missedHandoversFlagged: number; deliveryRemindersSent: number }> {
  if (!(await isPetitionsSchemaReady())) return { missedHandoversFlagged: 0, deliveryRemindersSent: 0 };
  const config = await getClarionPetitionsConfig();
  const res = await db.execute({
    sql: `SELECT * FROM clarion_petitions
          WHERE status IN ('collecting', 'target_reached', 'closed', 'ready')
            AND planned_submission_at IS NOT NULL`,
    args: [],
  });

  let flagged = 0;
  let reminders = 0;
  const nowMs = Date.now();
  const dayMs = 24 * 3600 * 1000;

  for (const row of res.rows) {
    const petitionId = String(row.id);
    const status = String(row.status);
    const plannedMs = Date.parse(String(row.planned_submission_at));
    if (Number.isFinite(plannedMs)) {
      const daysUntil = (plannedMs - nowMs) / dayMs;
      if (daysUntil > 0 && daysUntil <= 3) {
        await queueOrganizerNotices(
          petitionId,
          "delivery_due_3d",
          "Planned delivery date in 3 days",
          "Review readiness, pending signer exceptions, and two-person export approval ahead of your planned handover. Nothing is sent automatically.",
        );
        reminders++;
      } else if (daysUntil <= 0 && daysUntil > -1) {
        await queueOrganizerNotices(
          petitionId,
          "delivery_due_today",
          "Planned delivery date is today",
          "Prepare your approved package and record handover once delivered, or update your delivery date. Signing is not auto-closed.",
        );
        reminders++;
      }
    }

    if (
      !row.missed_handover_notified_at &&
      ["target_reached", "closed", "ready"].includes(status) &&
      isMissedHandover(row as Record<string, unknown>, config.backupReminderGraceHours)
    ) {
      await queueOrganizerNotices(
        petitionId,
        "handover_overdue",
        "Petition handover overdue",
        "Review the petition and agree a submission date or close as not submitted. Nothing is sent automatically.",
      );
      await db.execute({
        sql: "UPDATE clarion_petitions SET missed_handover_notified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?",
        args: [petitionId],
      });
      await addTimelineEvent({
        petitionId,
        eventType: "missed_handover_reminder",
        visibility: "public",
        title: "Target reached, not submitted — handover overdue",
        body: "The planned submission date passed without a recorded handover. Organizer and backup should review overdue handover in the app. No automatic submission or automatic register transfer occurs.",
        actorRole: "system",
      });
      flagged++;
    }
  }
  return { missedHandoversFlagged: flagged, deliveryRemindersSent: reminders };
}
