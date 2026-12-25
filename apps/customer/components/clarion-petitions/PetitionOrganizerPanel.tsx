"use client";
/* eslint-disable @next/next/no-img-element */

import {
  friendlyErrorMessage,
  type AcknowledgmentProofType,
  type PetitionExportRequestView,
  type PetitionOutcomeStatus,
  type PostSubmissionRequestView,
  type PublicPetitionView,
  type RestrictedSignerRow,
  type SubmissionChannel,
} from "@peebee/shared";
import {
  Archive,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  FileCheck2,
  FileText,
  Flag,
  Globe2,
  Handshake,
  LockKeyhole,
  Mail,
  MailCheck,
  Megaphone,
  PenLine,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Truck,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { CcChoices, CcConfirm, CcDateTime, CcTextField } from "../clarion/circles/controls";
import { api, getStoredToken } from "../../lib/api";
import { PetitionResults } from "./PetitionResults";
import { PetitionDock, PetitionProgress, PetitionSheet, PetitionStatus, PetitionTabs } from "./PetitionUi";

interface Props {
  petition: PublicPetitionView;
  onUpdated: (next: PublicPetitionView) => void;
  onBack?: () => void;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

type ManageSheet =
  | "edit_draft"
  | "update"
  | "wording"
  | "results"
  | "deliver"
  | "acknowledge"
  | "redirect"
  | "outcome"
  | "export_req"
  | null;

export function PetitionOrganizerPanel({ petition, onUpdated, onBack }: Props) {
  const [sheet, setSheet] = useState<ManageSheet>(null);
  const [channel, setChannel] = useState<SubmissionChannel>(
    petition.environment === "practice" ? "practice_simulation" : "in_person",
  );
  const [deliveredAt, setDeliveredAt] = useState<Date | null>(() => new Date());
  const [deliverRef, setDeliverRef] = useState("");
  const [dateOpen, setDateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"overview" | "signers" | "handover">("overview");
  const [confirmClose, setConfirmClose] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Edit draft
  const [draftTitle, setDraftTitle] = useState(petition.title);
  const [draftSummary, setDraftSummary] = useState(petition.summary);
  const [draftAction, setDraftAction] = useState(petition.requestedAction);

  // Version amendment
  const [amendAction, setAmendAction] = useState(petition.requestedAction);
  const [amendReason, setAmendReason] = useState("");

  // Evidence / Update upload
  const [evTitle, setEvTitle] = useState("");
  const [evDesc, setEvDesc] = useState("");
  const [evKind, setEvKind] = useState<"photo" | "document">("photo");

  // Restricted register & two-person export requests
  const [registerPurpose, setRegisterPurpose] = useState("Prepare authorized submission package");
  const [registerRows, setRegisterRows] = useState<RestrictedSignerRow[] | null>(null);
  const [exportRequests, setExportRequests] = useState<PetitionExportRequestView[]>([]);
  const [postSubRequests, setPostSubRequests] = useState<PostSubmissionRequestView[]>([]);

  // Acknowledgment, Redirection & Outcome tracking
  const latestSubmission = petition.submissions[0] ?? null;
  const [ackProofType, setAckProofType] = useState<AcknowledgmentProofType>("stamped_copy");
  const [ackReference, setAckReference] = useState("");
  const [ackNote, setAckNote] = useState("");
  const [redirectAuth, setRedirectAuth] = useState("");
  const [redirectOffice, setRedirectOffice] = useState("");
  const [redirectNote, setRedirectNote] = useState("");
  const [outcomeStatus, setOutcomeStatus] = useState<PetitionOutcomeStatus>("resolved");
  const [outcomeSummary, setOutcomeSummary] = useState("");

  const loadGovernance = useCallback(async () => {
    try {
      const [expRes, psRes] = await Promise.all([
        api.clarionPetitionListExportRequests(petition.id).catch(() => ({ exportRequests: [] })),
        api.clarionPetitionPostSubmissionRequests(petition.id).catch(() => ({ requests: [] })),
      ]);
      setExportRequests(expRes.exportRequests);
      setPostSubRequests(psRes.requests);
    } catch {
      /* ignore */
    }
  }, [petition.id]);

  useEffect(() => {
    const timer = setTimeout(() => void loadGovernance(), 0);
    return () => clearTimeout(timer);
  }, [loadGovernance]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const terminal = ["resolved", "partly_resolved", "declined", "not_submitted"].includes(petition.status);
  const draft = petition.status === "draft";
  const collecting = petition.status === "collecting" || petition.status === "target_reached";
  const pendingEvidence = petition.evidence.filter((e) => e.moderationStatus === "pending").length;

  const row = (
    Icon: LucideIcon,
    title: string,
    sub: string | null,
    onClick: () => void,
    opts: { danger?: boolean; disabled?: boolean } = {},
  ) => (
    <button
      type="button"
      className={"cc-row-btn" + (opts.danger ? " cp-pet-danger-row" : "")}
      disabled={busy || opts.disabled}
      onClick={onClick}
    >
      <span className={"cc-ico sm " + (opts.danger ? "red" : "grey")} aria-hidden>
        <Icon size={20} />
      </span>
      <span className="cc-sp">
        <span className="cc-t">{title}</span>
        {sub && <span className="cc-s">{sub}</span>}
      </span>
      <ChevronRight size={20} aria-hidden className="cp-pet-chev" />
    </button>
  );

  const downloadApprovedExport = (exportReq: PetitionExportRequestView) =>
    void run(async () => {
      const token = getStoredToken();
      if (!token) throw new Error("Sign in to download.");
      const linkRes = await api.clarionPetitionIssueExportDownload(petition.id, exportReq.id);
      const response = await fetch(`${API_BASE}${linkRes.downloadPath}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(body?.message || "Export unavailable; request fresh approval.");
      }
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${linkRes.packageCode}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`Downloaded approved restricted register (${linkRes.packageCode}).`);
      await loadGovernance();
    });

  const downloadPublicSummary = () =>
    void run(async () => {
      const res = await api.clarionPetitionCreatePackage(petition.id, {
        packageKind: "public_summary",
        purpose: "Organizer public summary PDF preview",
      });
      window.open(`${API_BASE}${res.downloadPath}`, "_blank", "noopener,noreferrer");
      setNotice("Public summary PDF opened (zero private signer details).");
    });

  const saveDraftEdits = () =>
    void run(async () => {
      const res = await api.clarionPetitionUpdateDraft(petition.id, {
        title: draftTitle.trim(),
        summary: draftSummary.trim(),
        requestedAction: draftAction.trim(),
      });
      onUpdated(res.petition);
      setSheet(null);
      setNotice("Draft changes saved.");
    });

  const postUpdate = () =>
    void run(async () => {
      await api.clarionPetitionAddEvidence(petition.id, {
        title: evTitle.trim(),
        description: evDesc.trim() || null,
        kind: evKind,
        publicUrl: petition.environment === "practice" ? "/clarion/update-streetlights.webp" : null,
      });
      const fresh = await api.clarionPetitionGet(petition.id);
      onUpdated(fresh.petition);
      setEvTitle("");
      setEvDesc("");
      setSheet(null);
      setNotice("Evidence/update submitted for privacy moderation before public display.");
    });

  const amend = () =>
    void run(async () => {
      const res = await api.clarionPetitionAmendVersion(petition.id, {
        requestedAction: amendAction.trim(),
        changeReason: amendReason.trim(),
        requiresReconsent: true,
      });
      onUpdated(res.petition);
      setAmendReason("");
      setSheet(null);
      await loadGovernance();
      setNotice(
        `Version ${res.petition.currentVersionNumber} published. ${res.invalidatedConsents} ${
          res.invalidatedConsents === 1 ? "signer needs" : "signers need"
        } renewed consent, and prior export approvals were invalidated.`,
      );
    });

  const requestRestrictedExport = () =>
    void run(async () => {
      const res = await api.clarionPetitionRequestExport(petition.id, {
        purpose: registerPurpose.trim(),
        recipientAuthorityName: petition.authorityName ?? undefined,
        recipientOffice: petition.authorityOffice ?? undefined,
        fieldScope: petition.requiredFields,
      });
      setSheet(null);
      await loadGovernance();
      setNotice(
        `Restricted export requested (${res.pkg.packageCode}). Two-person control: an independent authorized reviewer must approve before download.`,
      );
    });

  const deliver = () =>
    void run(async () => {
      const approved = exportRequests.find((r) => r.status === "approved");
      let pkgId = approved?.packageId ?? null;
      if (!pkgId) {
        const pkgs = (await api.clarionPetitionListPackages(petition.id)).packages.filter(
          (p) => p.packageKind === "restricted_register",
        );
        pkgId = pkgs[0]?.id ?? null;
      }
      if (!pkgId) {
        throw new Error("Request and obtain an approved restricted register package before recording formal delivery.");
      }
      const res = await api.clarionPetitionRecordSubmission(petition.id, {
        packageId: pkgId,
        recipientAuthorityName: petition.authorityName ?? "Receiver",
        recipientOffice: petition.authorityOffice,
        channel,
        submittedAt: (deliveredAt ?? new Date()).toISOString(),
        provenanceNote: deliverRef.trim() || null,
      });
      onUpdated(res.petition);
      setSheet(null);
      setDeliverRef("");
      setNotice("Delivery recorded (awaiting authority acknowledgment).");
    });

  const recordAck = () =>
    void run(async () => {
      if (!latestSubmission) return;
      const res = await api.clarionPetitionRecordAcknowledgment(petition.id, latestSubmission.id, {
        proofType: ackProofType,
        reference: ackReference.trim(),
        note: ackNote.trim() || null,
      });
      onUpdated(res.petition);
      setAckReference("");
      setAckNote("");
      setSheet(null);
      setNotice("Authority acknowledgment recorded.");
    });

  const recordRedir = () =>
    void run(async () => {
      if (!latestSubmission) return;
      const res = await api.clarionPetitionRecordRedirection(petition.id, latestSubmission.id, {
        redirectedToAuthority: redirectAuth.trim(),
        redirectedToOffice: redirectOffice.trim() || null,
        note: redirectNote.trim() || null,
      });
      onUpdated(res.petition);
      setRedirectAuth("");
      setRedirectOffice("");
      setRedirectNote("");
      setSheet(null);
      setNotice(
        `Redirection recorded. ${res.invalidatedConsents} signer(s) paused until renewed consent for the new office.`,
      );
    });

  const recordOutcome = () =>
    void run(async () => {
      if (!latestSubmission) return;
      const res = await api.clarionPetitionRecordOutcome(petition.id, latestSubmission.id, {
        outcomeStatus,
        responseSummary: outcomeSummary.trim(),
      });
      onUpdated(res.petition);
      setOutcomeSummary("");
      setSheet(null);
      setNotice("Official response and outcome recorded.");
    });

  const channels: { value: SubmissionChannel; label: string; icon: LucideIcon }[] =
    petition.environment === "practice"
      ? [{ value: "practice_simulation", label: "Practice delivery", icon: Handshake }]
      : [
          { value: "in_person", label: "In person", icon: Handshake },
          { value: "registered_mail", label: "Post", icon: Mail },
          { value: "official_portal", label: "Portal", icon: Globe2 },
          { value: "email_and_physical", label: "Email + copy", icon: MailCheck },
        ];

  const publish = () => {
    void run(async () => {
      const res = await api.clarionPetitionPublish(petition.id);
      onUpdated(res.petition);
      setNotice("Petition published.");
    });
  };

  return (
    <div className="cc cp-pet-manage">
      <div className="cp-pet-toolbar">
        <h2>Manage</h2>
      </div>
      <div className="cc-card cp-pet-manage-head">
        <img src={petition.coverUrl} alt="" />
        <div>
          <strong>{petition.title}</strong>
          <small>
            {petition.affectedAreaLabel} · v{petition.currentVersionNumber} · {petition.statusLabel}
          </small>
          <PetitionProgress petition={petition} />
        </div>
      </div>

      <PetitionTabs
        label="Manage petition"
        value={tab}
        onChange={setTab}
        options={[
          { value: "overview", label: "Overview" },
          { value: "signers", label: "Signers & PDF", count: petition.counts.pendingReview + exportRequests.filter((r) => r.status === "pending_approval").length },
          { value: "handover", label: "Handover", count: petition.submissions.length },
        ]}
      />

      {notice && <PetitionStatus tone="ok">{notice}</PetitionStatus>}
      {error && <PetitionStatus tone="error">{error}</PetitionStatus>}

      {tab === "overview" && (
        <>
          <div className="cp-pet-stats">
            <div className="cp-pet-stat">
              <strong>{petition.counts.eligible.toLocaleString("en-UG")}</strong>
              <span>Eligible</span>
            </div>
            <div className="cp-pet-stat">
              <strong>{petition.counts.pendingReview.toLocaleString("en-UG")}</strong>
              <span>Pending review</span>
            </div>
            <div className="cp-pet-stat">
              <strong>{petition.counts.withdrawn.toLocaleString("en-UG")}</strong>
              <span>Withdrawn</span>
            </div>
            <div className="cp-pet-stat">
              <strong>{(petition.counts.ineligible + petition.counts.reconsentRequired).toLocaleString("en-UG")}</strong>
              <span>Ineligible / Re-consent</span>
            </div>
          </div>

          <div className="cc-card cp-pet-detail-list">
            <strong>Readiness & verification</strong>
            <div className="cp-pet-pills">
              <span className={"cp-pet-pill " + (petition.authorityStatus === "verified" ? "cp-pet-pill--ok" : "cp-pet-pill--gold")}>
                Authority: {petition.authorityStatus}
              </span>
              <span className="cp-pet-pill">Format: {petition.legalFormatProfile.confirmationStatus}</span>
              <span className="cp-pet-pill">Backup: {petition.backupOrganizerStatus}</span>
              {pendingEvidence > 0 && <span className="cp-pet-pill cp-pet-pill--gold">{pendingEvidence} evidence pending review</span>}
            </div>
          </div>

          <div className="cc-card cp-pet-rows">
            {draft &&
              row(PenLine, "Edit draft", "Update title, summary, or requested action", () => {
                setDraftTitle(petition.title);
                setDraftSummary(petition.summary);
                setDraftAction(petition.requestedAction);
                setSheet("edit_draft");
              })}
            {collecting &&
              row(CheckCircle2, "Close & mark ready for submission", petition.statusLabel, () =>
                void run(async () => {
                  const res = await api.clarionPetitionSetStatus(petition.id, { status: "ready" });
                  onUpdated(res.petition);
                  setNotice("Petition marked ready for submission.");
                }),
              )}
            {!draft &&
              !terminal &&
              row(Megaphone, "Add evidence or update", "Moderated for privacy before public display", () =>
                setSheet("update"),
              )}
            {!draft &&
              !terminal &&
              row(PenLine, "Amend wording & renew consent", "Invalidates stale packages & pauses prior consents", () =>
                setSheet("wording"),
              )}
            {petition.viewerCanManage &&
              row(FileText, draft ? "Results preview" : "Aggregate results", "No private signer details", () =>
                setSheet("results"),
              )}
            {!draft &&
              row(Download, "Public summary PDF", "Privacy-safe totals & timeline only", () => downloadPublicSummary())}
            {row(
              LockKeyhole,
              "Backup organizer",
              (petition.backupOrganizerName ?? "None") +
                " · " +
                petition.backupOrganizerStatus.replace(/_/g, " ") +
                " (register access requires separate admin approval)",
              () => {},
              { disabled: true },
            )}
            {!terminal &&
              row(Archive, "Close petition", "Signing stops for everyone", () => setConfirmClose(true), {
                danger: true,
              })}
          </div>
        </>
      )}

      {tab === "signers" && (
        <>
          <CcTextField label="Purpose for register inspection / export" value={registerPurpose} onChange={setRegisterPurpose} />
          <div className="cc-card cp-pet-rows">
            {row(
              Eye,
              "View eligible signer register",
              petition.viewerHasRegisterAccess ? "Purpose-logged & audited" : "Restricted — requires authorization",
              () =>
                void run(async () => {
                  const res = await api.clarionPetitionRegister(petition.id, registerPurpose);
                  setRegisterRows(res.signers);
                  setNotice(`${res.total} eligible ${res.total === 1 ? "signer" : "signers"} loaded (audited).`);
                }),
              { disabled: !petition.viewerHasRegisterAccess },
            )}
            {row(
              ShieldCheck,
              "Request restricted register PDF",
              "Two-person control: requires independent reviewer approval",
              () => setSheet("export_req"),
              { disabled: !petition.viewerHasRegisterAccess || draft },
            )}
          </div>

          {exportRequests.length > 0 && (
            <div className="cc-card cp-pet-detail-list">
              <strong>Restricted export approvals (two-person control)</strong>
              {exportRequests.map((req) => (
                <div key={req.id} className="cp-pet-signer">
                  <div className="cp-pet-pills">
                    <span
                      className={
                        "cp-pet-pill " +
                        (req.status === "approved"
                          ? "cp-pet-pill--ok"
                          : req.status === "pending_approval"
                            ? "cp-pet-pill--gold"
                            : "")
                      }
                    >
                      {req.status.replace(/_/g, " ")}
                    </span>
                    <span className="cp-pet-pill">{req.packageCode ?? req.packageId}</span>
                    <span className="cp-pet-pill">v{req.versionNumber ?? petition.currentVersionNumber}</span>
                  </div>
                  <small>
                    Recipient: {req.recipientAuthorityName} · Scope: {req.fieldScope.join(", ")}
                  </small>
                  {req.status === "pending_approval" && (
                    <small>Awaiting independent reviewer approval (requester cannot self-approve).</small>
                  )}
                  {req.status === "approved" && (
                    <div className="cp-pet-pair">
                      <button
                        type="button"
                        className="cp-pet-btn cp-pet-btn--gold"
                        disabled={busy}
                        onClick={() => downloadApprovedExport(req)}
                      >
                        <Download size={16} aria-hidden /> Download approved PDF
                      </button>
                      <button
                        type="button"
                        className="cp-pet-btn cp-pet-btn--muted"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await api.clarionPetitionRevokeExportRequest(petition.id, req.id, "Revoked by organizer");
                            await loadGovernance();
                            setNotice("Restricted export approval revoked.");
                          })
                        }
                      >
                        <XCircle size={16} aria-hidden /> Revoke
                      </button>
                    </div>
                  )}
                  {req.revocationReason && <small>Note: {req.revocationReason}</small>}
                </div>
              ))}
            </div>
          )}

          {registerRows &&
            (registerRows.length ? (
              <div className="cp-pet-signers">
                {registerRows.map((r) => (
                  <div key={r.signatureId} className="cc-card cp-pet-signer">
                    <strong>{r.legalName}</strong>
                    <small>{r.formattedAddress}</small>
                    <div className="cp-pet-pills">
                      <span className="cp-pet-pill">{r.signerRef}</span>
                      <span className="cp-pet-pill">{r.signatureState.replace(/_/g, " ")}</span>
                      <span className="cp-pet-pill">Phone {r.phoneStatus.replace(/_/g, " ")}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="cp-pet-empty">
                <span>
                  <FileText size={30} />
                </span>
                <strong>No eligible signers yet</strong>
              </div>
            ))}
        </>
      )}

      {tab === "handover" && (
        <>
          <div className="cc-card cp-pet-rows">
            {!draft &&
              !terminal &&
              petition.viewerHasRegisterAccess &&
              row(Truck, "Record approved handover", petition.authorityName ?? "Requires verified authority", () =>
                setSheet("deliver"),
              )}
            {latestSubmission &&
              latestSubmission.acknowledgmentStatus === "awaiting" &&
              row(FileCheck2, "Record authority acknowledgment", "Stamped copy, case reference, or official reply", () =>
                setSheet("acknowledge"),
              )}
            {latestSubmission &&
              !terminal &&
              row(RefreshCw, "Record authority redirection", "Redirects office & requires renewed signer consent", () =>
                setSheet("redirect"),
              )}
            {latestSubmission &&
              !terminal &&
              row(Flag, "Record official response & outcome", "Resolved, partly resolved, or declined", () =>
                setSheet("outcome"),
              )}
          </div>

          {petition.submissions.length > 0 && (
            <div className="cc-card cp-pet-detail-list">
              <strong>Submission history</strong>
              {petition.submissions.map((s) => (
                <div key={s.id} className="cp-pet-signer">
                  <strong>{s.recipientAuthorityName}</strong>
                  <small>
                    {s.channel.replace(/_/g, " ")} · Status: {s.acknowledgmentStatus}
                    {s.acknowledgmentReference ? ` · Ref: ${s.acknowledgmentReference}` : ""}
                  </small>
                  {s.redirectedToAuthority && <small>Redirected to: {s.redirectedToAuthority}</small>}
                  {s.responseSummary && <small>Response ({s.outcomeStatus}): {s.responseSummary}</small>}
                </div>
              ))}
            </div>
          )}

          {postSubRequests.length > 0 && (
            <div className="cc-card cp-pet-detail-list">
              <strong>
                <ShieldAlert size={16} className="inline" /> Post-submission correction & withdrawal requests
              </strong>
              {postSubRequests.map((r) => (
                <div key={r.id} className="cp-pet-signer">
                  <div className="cp-pet-pills">
                    <span className="cp-pet-pill">{r.kind}</span>
                    <span className="cp-pet-pill cp-pet-pill--gold">{r.status.replace(/_/g, " ")}</span>
                  </div>
                  <small>{r.minimumDisclosureSummary}</small>
                  {r.authorityReference && <small>Authority ref: {r.authorityReference}</small>}
                  {r.dispositionNote && <small>Disposition: {r.dispositionNote}</small>}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {terminal ? (
        <PetitionDock back={onBack} action={() => onBack?.()} label="Done" />
      ) : draft ? (
        <PetitionDock back={onBack} icon={Send} confirm action={publish} disabled={busy} label="Publish petition" />
      ) : (
        <PetitionDock back={onBack} icon={Megaphone} action={() => setSheet("update")} disabled={busy} label="Post update" />
      )}

      {sheet === "edit_draft" && (
        <PetitionSheet title="Edit draft" close={() => setSheet(null)}>
          <CcTextField label="Title" value={draftTitle} onChange={setDraftTitle} />
          <CcTextField label="Requested action" value={draftAction} onChange={setDraftAction} multiline />
          <CcTextField label="Summary" value={draftSummary} onChange={setDraftSummary} multiline />
          <PetitionDock
            action={saveDraftEdits}
            disabled={busy || draftTitle.trim().length < 4 || draftSummary.trim().length < 10 || draftAction.trim().length < 10}
            busy={busy}
            label="Save draft"
          />
        </PetitionSheet>
      )}

      {sheet === "update" && (
        <PetitionSheet title="Add evidence or update" close={() => setSheet(null)}>
          <CcChoices
            label="Type"
            value={evKind}
            columns={2}
            onChange={(v) => setEvKind(v as "photo" | "document")}
            options={[
              { value: "photo", label: "Photo", icon: Eye },
              { value: "document", label: "Document / reference", icon: FileText },
            ]}
          />
          <CcTextField label="Title" value={evTitle} onChange={setEvTitle} placeholder="Council meets on 15 Jan" />
          <CcTextField
            label="Description (no private household details, receipts, or children's identifying info)"
            value={evDesc}
            onChange={setEvDesc}
            multiline
          />
          <PetitionDock action={postUpdate} icon={Send} disabled={busy || evTitle.trim().length < 2} busy={busy} label="Submit for privacy review" />
        </PetitionSheet>
      )}

      {sheet === "wording" && (
        <PetitionSheet title="Change wording & renew consent" close={() => setSheet(null)}>
          <CcTextField label="What should change?" value={amendAction} onChange={setAmendAction} multiline />
          <CcTextField label="Reason for change" value={amendReason} onChange={setAmendReason} />
          <PetitionDock action={amend} disabled={busy || amendReason.trim().length < 4} busy={busy} label="Publish new version" />
        </PetitionSheet>
      )}

      {sheet === "export_req" && (
        <PetitionSheet title="Request restricted register PDF" close={() => setSheet(null)}>
          <div className="cc-card cp-pet-detail-list">
            <strong>Mandatory two-person disclosure control</strong>
            <small>
              Recipient: {petition.authorityName ?? "Unresolved"}
              {petition.authorityOffice ? ` · ${petition.authorityOffice}` : ""}
            </small>
            <small>Consented fields: {petition.requiredFields.join(", ")}</small>
            <small>
              An independently authorized reviewer (not you) must approve this exact package hash and recipient before download. Any amendment or withdrawal before handover invalidates approval.
            </small>
          </div>
          <CcTextField label="Purpose of disclosure" value={registerPurpose} onChange={setRegisterPurpose} />
          <PetitionDock
            action={requestRestrictedExport}
            icon={ShieldCheck}
            disabled={busy || registerPurpose.trim().length < 5}
            busy={busy}
            label="Submit for independent approval"
          />
        </PetitionSheet>
      )}

      {sheet === "deliver" && (
        <PetitionSheet title="Record approved handover" sub={petition.authorityName ?? undefined} icon={Truck} close={() => setSheet(null)}>
          <CcChoices label="How" value={channel} columns={2} onChange={setChannel} options={channels} />
          <div className="cc-fieldwrap">
            <span className="cc-label">Delivered on</span>
            <button type="button" className="cc-field" onClick={() => setDateOpen(true)}>
              <CalendarDays size={20} aria-hidden />
              <span className="cc-field-text">
                {(deliveredAt ?? new Date()).toLocaleString("en-UG", {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                  hour: "numeric",
                })}
              </span>
              <ChevronRight size={20} aria-hidden className="cp-pet-chev" />
            </button>
          </div>
          {dateOpen && (
            <PetitionSheet title="Delivered on" icon={CalendarDays} close={() => setDateOpen(false)}>
              <CcDateTime value={deliveredAt} onChange={setDeliveredAt} />
              <PetitionDock icon={CalendarDays} action={() => setDateOpen(false)} label="Done" />
            </PetitionSheet>
          )}
          <CcTextField label="Handover receipt or provenance note" value={deliverRef} onChange={setDeliverRef} maxLength={500} placeholder="Optional" />
          <PetitionDock action={deliver} icon={Truck} confirm disabled={busy} busy={busy} label="Record handover" />
        </PetitionSheet>
      )}

      {sheet === "acknowledge" && (
        <PetitionSheet title="Record authority acknowledgment" close={() => setSheet(null)}>
          <CcChoices
            label="Evidence of acknowledgment"
            value={ackProofType}
            columns={2}
            onChange={(v) => setAckProofType(v as AcknowledgmentProofType)}
            options={[
              { value: "stamped_copy", label: "Stamped copy", icon: FileCheck2 },
              { value: "case_reference", label: "Case reference", icon: FileText },
              { value: "official_reply", label: "Official reply", icon: MailCheck },
            ]}
          />
          <CcTextField label="Official reference number" value={ackReference} onChange={setAckReference} placeholder="e.g. EMC/WORKS/2026/041" />
          <CcTextField label="Notes (optional)" value={ackNote} onChange={setAckNote} multiline />
          <PetitionDock
            action={recordAck}
            icon={FileCheck2}
            disabled={busy || ackReference.trim().length < 3}
            busy={busy}
            label="Save acknowledgment"
          />
        </PetitionSheet>
      )}

      {sheet === "redirect" && (
        <PetitionSheet title="Record authority redirection" close={() => setSheet(null)}>
          <CcTextField label="Redirected to authority" value={redirectAuth} onChange={setRedirectAuth} placeholder="Authority name" />
          <CcTextField label="Office / committee (optional)" value={redirectOffice} onChange={setRedirectOffice} />
          <CcTextField label="Redirection note" value={redirectNote} onChange={setRedirectNote} multiline />
          <PetitionDock
            action={recordRedir}
            icon={RefreshCw}
            disabled={busy || redirectAuth.trim().length < 2}
            busy={busy}
            label="Record redirection & pause consent"
          />
        </PetitionSheet>
      )}

      {sheet === "outcome" && (
        <PetitionSheet title="Record official response & outcome" close={() => setSheet(null)}>
          <CcChoices
            label="Outcome"
            value={outcomeStatus}
            columns={2}
            onChange={(v) => setOutcomeStatus(v as PetitionOutcomeStatus)}
            options={[
              { value: "resolved", label: "Resolved", icon: CheckCircle2 },
              { value: "partly_resolved", label: "Partly resolved", icon: Flag },
              { value: "declined", label: "Declined", icon: XCircle },
            ]}
          />
          <CcTextField label="Summary of official response" value={outcomeSummary} onChange={setOutcomeSummary} multiline />
          <PetitionDock
            action={recordOutcome}
            icon={Flag}
            disabled={busy || outcomeSummary.trim().length < 5}
            busy={busy}
            label="Save outcome"
          />
        </PetitionSheet>
      )}

      {sheet === "results" && (
        <PetitionSheet title={draft ? "Results preview" : "Results"} close={() => setSheet(null)}>
          <PetitionResults key={petition.id} petition={petition} />
          <PetitionDock action={() => setSheet(null)} label="Done" />
        </PetitionSheet>
      )}

      <CcConfirm
        open={confirmClose}
        icon={Archive}
        title="Close this petition?"
        body="Signing stops for everyone."
        confirmLabel="Close"
        onCancel={() => setConfirmClose(false)}
        busy={busy}
        onConfirm={() => {
          setConfirmClose(false);
          void run(async () => {
            const res = await api.clarionPetitionSetStatus(petition.id, {
              status: "not_submitted",
              note: "Closed without submission.",
            });
            onUpdated(res.petition);
            setNotice("Petition closed.");
          });
        }}
      />
    </div>
  );
}
