"use client";

import {
  friendlyErrorMessage,
  type AcknowledgmentProofType,
  type PetitionOutcomeStatus,
  type PetitionPackageView,
  type PublicPetitionView,
  type RestrictedSignerRow,
  type SubmissionChannel,
} from "@peebee/shared";
import { Download, FileCheck2, LockKeyhole, Send, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { api,getStoredToken } from "../../lib/api";

interface Props {
  petition: PublicPetitionView;
  onUpdated: (next: PublicPetitionView) => void;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

export function PetitionOrganizerPanel({ petition, onUpdated }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Version amendment
  const [amendAction, setAmendAction] = useState(petition.requestedAction);
  const [amendReason, setAmendReason] = useState("");

  // Evidence upload (metadata + URL)
  const [evTitle, setEvTitle] = useState("");
  const [evDesc, setEvDesc] = useState("");

  // Restricted register & packages
  const [registerPurpose, setRegisterPurpose] = useState("Prepare authorized submission package");
  const [registerRows, setRegisterRows] = useState<RestrictedSignerRow[] | null>(null);
  const [lastPkg, setLastPkg] = useState<{ pkg: PetitionPackageView; downloadPath: string } | null>(null);

  // Submission & Acknowledgment & Redirection & Outcome
  const [subChannel, setSubChannel] = useState<SubmissionChannel>(
    petition.environment === "practice" ? "practice_simulation" : "in_person",
  );
  const [subNote, setSubNote] = useState("");
  const [ackProofType, setAckProofType] = useState<AcknowledgmentProofType>("stamped_copy");
  const [ackRef, setAckRef] = useState("");
  const [redirectAuth, setRedirectAuth] = useState("");
  const [redirectOffice, setRedirectOffice] = useState("");
  const [outcomeStatus, setOutcomeStatus] = useState<PetitionOutcomeStatus>("resolved");
  const [outcomeSummary, setOutcomeSummary] = useState("");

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

  const latestSubmission = petition.submissions[0] ?? null;

  return (
    <div className="space-y-4">
      {notice && (
        <div className="cp-pet-alert cp-pet-alert--ok" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="cp-pet-alert cp-pet-alert--error" role="alert">
          {error}
        </div>
      )}

      {/* Draft & Lifecycle Actions */}
      <section className="cp-pet-card">
        <h3 className="text-base font-extrabold text-ink">Organizer controls &amp; lifecycle state</h3>
        <p className="text-xs text-ink-500">
          Current status: <strong>{petition.statusLabel}</strong> · Backup organizer:{" "}
          <strong>{petition.backupOrganizerName ?? "None"}</strong> ({petition.backupOrganizerStatus}).
          Target reached or generating a PDF never marks a petition submitted.
        </p>
        <div className="flex flex-wrap gap-2">
          {petition.status === "draft" && (
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--gold"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const res = await api.clarionPetitionPublish(petition.id);
                  onUpdated(res.petition);
                  setNotice("Petition published and material wording locked.");
                })
              }
            >
              Publish petition
            </button>
          )}
          {(petition.status === "collecting" || petition.status === "target_reached") && (
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--ink"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const res = await api.clarionPetitionSetStatus(petition.id, { status: "ready" });
                  onUpdated(res.petition);
                  setNotice("Marked Ready for submission.");
                })
              }
            >
              Mark ready for submission
            </button>
          )}
          {!["submitted", "acknowledged", "resolved", "partly_resolved", "declined", "not_submitted"].includes(petition.status) && (
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--muted"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const res = await api.clarionPetitionSetStatus(petition.id, {
                    status: "not_submitted",
                    note: "Closed honestly as not submitted.",
                  });
                  onUpdated(res.petition);
                  setNotice("Petition closed honestly as not submitted.");
                })
              }
            >
              Close as not submitted
            </button>
          )}
        </div>
      </section>

      {/* Restricted Register & PDF Package Export */}
      <section className="cp-pet-card">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-ink">
          <LockKeyhole size={17} aria-hidden /> Restricted Signer Register &amp; PDF Packages
        </h3>
        <p className="text-xs text-ink-500">
          Every register view and export is purpose-scoped, time-limited, and logged in the audit log. Public Summary
          PDF and Restricted Register PDF are strictly separate.
        </p>
        <label className="cp-pet-label" htmlFor="org-reg-purpose">
          Stated purpose for register access / export
          <input
            id="org-reg-purpose"
            value={registerPurpose}
            onChange={(e) => setRegisterPurpose(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="cp-pet-btn cp-pet-btn--muted"
            disabled={busy || !petition.viewerHasRegisterAccess}
            onClick={() =>
              void run(async () => {
                const res = await api.clarionPetitionRegister(petition.id, registerPurpose);
                setRegisterRows(res.signers);
                setNotice(`Loaded ${res.total} signer record(s) (access logged).`);
              })
            }
          >
            Inspect restricted register
          </button>
          <button
            type="button"
            className="cp-pet-btn cp-pet-btn--gold"
            disabled={busy || !petition.viewerHasRegisterAccess}
            onClick={() =>
              void run(async () => {
                const res = await api.clarionPetitionCreatePackage(petition.id, {
                  packageKind: "restricted_register",
                  purpose: registerPurpose,
                });
                setLastPkg(res);
                setNotice(`Restricted package ${res.pkg.packageCode} generated (link expires ${res.pkg.downloadExpiresAt}).`);
              })
            }
          >
            <Download size={16} aria-hidden /> Generate Restricted Register PDF
          </button>
        </div>

        {!petition.viewerHasRegisterAccess && (
          <p className="text-xs text-ink-500">
            Register access is locked for backup organizers until admin verifies consent and approves handover.
          </p>
        )}

        {lastPkg && (
          <div className="cp-pet-banner cp-pet-banner--warn">
            <div className="text-xs">
              <strong>Package {lastPkg.pkg.packageCode}</strong> (v{lastPkg.pkg.versionNumber} ·{" "}
              {lastPkg.pkg.eligibleCount} eligible) · Integrity:{" "}
              <span className="cp-pet-code">{lastPkg.pkg.integritySha256.slice(0, 14)}</span>
            </div>
            <button type="button" className="cp-pet-btn cp-pet-btn--ink" onClick={async()=>{try{
              const token=getStoredToken();if(!token) throw new Error("Sign in to download.");
              const response=await fetch(`${API_BASE}${lastPkg.downloadPath}`,{headers:{Authorization:`Bearer ${token}`},cache:"no-store"});
              if(!response.ok) throw new Error("Export unavailable; generate another.");
              const url=URL.createObjectURL(await response.blob());const a=document.createElement("a");a.href=url;a.download=`${lastPkg.pkg.packageCode}.pdf`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
            }catch(e){setError(friendlyErrorMessage(e));}}}>Download PDF</button>
          </div>
        )}

        {registerRows && (
          <div className="cp-pet-table-wrap">
            <table className="cp-pet-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Legal name</th>
                  <th>Structured address</th>
                  <th>Tiers</th>
                  <th>State</th>
                </tr>
              </thead>
              <tbody>
                {registerRows.map((r) => (
                  <tr key={r.signatureId}>
                    <td>{r.signerRef}</td>
                    <td>{r.legalName}</td>
                    <td>{r.formattedAddress}</td>
                    <td>
                      Phone: {r.phoneStatus}
                      <br />
                      Residency: {r.residencyStatus}
                    </td>
                    <td>{r.signatureState}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Submission, Acknowledgment, Redirection & Outcome */}
      <section className="cp-pet-card">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-ink">
          <Send size={17} aria-hidden /> Submission, Acknowledgment &amp; Outcome
        </h3>

        {lastPkg && lastPkg.pkg.packageKind === "restricted_register" && (
          <div className="space-y-3 rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
            <p className="text-xs font-bold text-ink">Record submission of package {lastPkg.pkg.packageCode}</p>
            <div className="cp-pet-field-grid cp-pet-field-grid--2">
              <label className="cp-pet-label" htmlFor="org-sub-channel">
                Submission channel
                <select
                  id="org-sub-channel"
                  value={subChannel}
                  onChange={(e) => setSubChannel(e.target.value as SubmissionChannel)}
                >
                  {petition.environment === "practice" ? (
                    <option value="practice_simulation">Practice simulation (no real contact)</option>
                  ) : (
                    <>
                      <option value="in_person">In-person registry delivery</option>
                      <option value="official_portal">Official authority portal</option>
                      <option value="registered_mail">Registered mail</option>
                      <option value="email_and_physical">Email + physical copy</option>
                    </>
                  )}
                </select>
              </label>
              <label className="cp-pet-label" htmlFor="org-sub-note">
                Provenance / delivery note
                <input
                  id="org-sub-note"
                  placeholder="e.g. Delivered to Town Clerk registry desk"
                  value={subNote}
                  onChange={(e) => setSubNote(e.target.value)}
                />
              </label>
            </div>
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--gold"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const res = await api.clarionPetitionRecordSubmission(petition.id, {
                    packageId: lastPkg.pkg.id,
                    recipientAuthorityName: petition.authorityName || "Example Authority",
                    recipientOffice: petition.authorityOffice,
                    channel: subChannel,
                    provenanceNote: subNote.trim() || null,
                  });
                  onUpdated(res.petition);
                  setNotice("Submission recorded. Status is now Submitted (awaiting credible office acknowledgment).");
                })
              }
            >
              Record submission
            </button>
          </div>
        )}

        {latestSubmission && (
          <div className="space-y-3 rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
            <p className="text-xs font-bold text-ink">
              Latest submission ({latestSubmission.id}) — Status: {latestSubmission.acknowledgmentStatus}
            </p>
            <div className="cp-pet-field-grid cp-pet-field-grid--2">
              <label className="cp-pet-label" htmlFor="org-ack-type">
                Acknowledgment proof type (email alone not accepted)
                <select
                  id="org-ack-type"
                  value={ackProofType}
                  onChange={(e) => setAckProofType(e.target.value as AcknowledgmentProofType)}
                >
                  <option value="stamped_copy">Stamped copy</option>
                  <option value="case_reference">Official case / registry number</option>
                  <option value="official_reply">Official written reply</option>
                </select>
              </label>
              <label className="cp-pet-label" htmlFor="org-ack-ref">
                Proof reference / case number *
                <input
                  id="org-ack-ref"
                  placeholder="e.g. EMC/WORKS/2026/041"
                  value={ackRef}
                  onChange={(e) => setAckRef(e.target.value)}
                />
              </label>
            </div>
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--ink"
              disabled={busy || ackRef.trim().length < 3}
              onClick={() =>
                void run(async () => {
                  const res = await api.clarionPetitionRecordAcknowledgment(petition.id, latestSubmission.id, {
                    proofType: ackProofType,
                    reference: ackRef.trim(),
                  });
                  onUpdated(res.petition);
                  setAckRef("");
                  setNotice("Credible office acknowledgment recorded.");
                })
              }
            >
              <FileCheck2 size={16} aria-hidden /> Record acknowledgment
            </button>

            <div className="border-t border-ink/10 pt-3 space-y-2">
              <p className="text-xs font-bold text-ink">If redirected to another office (requires renewed signer consent)</p>
              <div className="cp-pet-field-grid cp-pet-field-grid--2">
                <input
                  placeholder="Redirected authority name"
                  value={redirectAuth}
                  onChange={(e) => setRedirectAuth(e.target.value)}
                />
                <input
                  placeholder="Redirected office (optional)"
                  value={redirectOffice}
                  onChange={(e) => setRedirectOffice(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="cp-pet-btn cp-pet-btn--muted"
                disabled={busy || redirectAuth.trim().length < 2}
                onClick={() =>
                  void run(async () => {
                    const res = await api.clarionPetitionRecordRedirection(petition.id, latestSubmission.id, {
                      redirectedToAuthority: redirectAuth.trim(),
                      redirectedToOffice: redirectOffice.trim() || null,
                    });
                    onUpdated(res.petition);
                    setRedirectAuth("");
                    setNotice(
                      `Redirection recorded. ${res.invalidatedConsents} signer(s) paused until renewed consent before any transfer.`,
                    );
                  })
                }
              >
                Record redirection &amp; pause register transfer
              </button>
            </div>

            <div className="border-t border-ink/10 pt-3 space-y-2">
              <p className="text-xs font-bold text-ink">Record official response &amp; outcome</p>
              <div className="cp-pet-field-grid cp-pet-field-grid--2">
                <select
                  value={outcomeStatus}
                  onChange={(e) => setOutcomeStatus(e.target.value as PetitionOutcomeStatus)}
                >
                  <option value="resolved">Resolved</option>
                  <option value="partly_resolved">Partly resolved</option>
                  <option value="declined">Declined by authority</option>
                </select>
                <input
                  placeholder="Summary of authority response & next steps"
                  value={outcomeSummary}
                  onChange={(e) => setOutcomeSummary(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="cp-pet-btn cp-pet-btn--gold"
                disabled={busy || outcomeSummary.trim().length < 5}
                onClick={() =>
                  void run(async () => {
                    const res = await api.clarionPetitionRecordOutcome(petition.id, latestSubmission.id, {
                      outcomeStatus,
                      responseSummary: outcomeSummary.trim(),
                    });
                    onUpdated(res.petition);
                    setOutcomeSummary("");
                    setNotice("Outcome recorded on public timeline.");
                  })
                }
              >
                Record outcome
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Material Wording Amendment & Evidence */}
      <section className="cp-pet-card">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-ink">
          <ShieldAlert size={17} aria-hidden /> Formal wording change &amp; supporting evidence
        </h3>
        <div className="space-y-2">
          <label className="cp-pet-label" htmlFor="org-amend-action">
            Updated requested action (creates new version &amp; requires re-consent)
            <textarea
              id="org-amend-action"
              rows={2}
              value={amendAction}
              onChange={(e) => setAmendAction(e.target.value)}
            />
          </label>
          <label className="cp-pet-label" htmlFor="org-amend-reason">
            Reason for material change *
            <input
              id="org-amend-reason"
              placeholder="e.g. Clarified exact pole locations after resident meeting"
              value={amendReason}
              onChange={(e) => setAmendReason(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="cp-pet-btn cp-pet-btn--muted"
            disabled={busy || amendReason.trim().length < 4}
            onClick={() =>
              void run(async () => {
                const res = await api.clarionPetitionAmendVersion(petition.id, {
                  requestedAction: amendAction.trim(),
                  changeReason: amendReason.trim(),
                  requiresReconsent: true,
                });
                onUpdated(res.petition);
                setAmendReason("");
                setNotice(
                  `Published version v${res.petition.currentVersionNumber}. ${res.invalidatedConsents} prior consent(s) now require re-consent.`,
                );
              })
            }
          >
            Publish new version &amp; require re-consent
          </button>
        </div>

        <div className="border-t border-ink/10 pt-3 space-y-2">
          <p className="text-xs font-bold text-ink">Attach supporting evidence (stored separately from signer register)</p>
          <div className="cp-pet-field-grid cp-pet-field-grid--2">
            <input
              placeholder="Evidence title (e.g. Unlit road stretch photo)"
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
            />
            <input
              placeholder="Description (no private personal details)"
              value={evDesc}
              onChange={(e) => setEvDesc(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="cp-pet-btn cp-pet-btn--muted"
            disabled={busy || evTitle.trim().length < 2}
            onClick={() =>
              void run(async () => {
                await api.clarionPetitionAddEvidence(petition.id, {
                  title: evTitle.trim(),
                  description: evDesc.trim() || null,
                  kind: "photo",
                  publicUrl: "/clarion/update-streetlights.webp",
                });
                const fresh = await api.clarionPetitionGet(petition.id);
                onUpdated(fresh.petition);
                setEvTitle("");
                setEvDesc("");
                setNotice("Evidence uploaded to privacy moderation queue (kept separate from signer register).");
              })
            }
          >
            Submit evidence for privacy review
          </button>
        </div>
      </section>
    </div>
  );
}
