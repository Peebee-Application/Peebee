"use client";

import {
  friendlyErrorMessage,
  type PetitionPackageView,
  type PublicPetitionView,
  type RestrictedSignerRow,
} from "@peebee/shared";
import { Download, LockKeyhole, ShieldAlert } from "lucide-react";
import { PetitionResults } from "./PetitionResults";
import { PetitionProgress, PetitionSheet } from "./PetitionUi";
import { useState } from "react";
import { api,getStoredToken } from "../../lib/api";

interface Props {
  petition: PublicPetitionView;
  onUpdated: (next: PublicPetitionView) => void;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

export function PetitionOrganizerPanel({ petition, onUpdated }: Props) {
  const [busy, setBusy] = useState(false);
  const [tab,setTab]=useState<"overview"|"signers"|"updates"|"comments">("overview");
  const [confirmClose,setConfirmClose]=useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Version amendment
  const [amendAction, setAmendAction] = useState(petition.requestedAction);
  const [amendReason, setAmendReason] = useState("");

  // Evidence upload (metadata + URL)
  const [evTitle, setEvTitle] = useState("");
  const [evDesc, setEvDesc] = useState("");

  // Restricted register & packages
  const [registerPurpose, setRegisterPurpose] = useState("Review signer eligibility");
  const [registerRows, setRegisterRows] = useState<RestrictedSignerRow[] | null>(null);
  const [lastPkg, setLastPkg] = useState<{ pkg: PetitionPackageView; downloadPath: string } | null>(null);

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

      <div className="cp-pet-card"><strong>{petition.title}</strong><small>{petition.affectedAreaLabel}</small><PetitionProgress petition={petition}/></div><div className="filter-bar cp-pet-segments" role="tablist" aria-label="Manage petition">{(["overview","signers","updates","comments"] as const).map(t=><button key={t} role="tab" aria-selected={tab===t} onClick={()=>setTab(t)}>{t[0].toUpperCase()+t.slice(1)}</button>)}</div>
      {tab==="overview"&&<><div className="cp-pet-stats"><div className="cp-pet-stat"><strong>{petition.counts.eligible}</strong><span>Signed</span></div><div className="cp-pet-stat"><strong>{petition.counts.pendingReview}</strong><span>To review</span></div></div><PetitionResults key={petition.id} petition={petition} />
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
                  setNotice("Results ready for review.");
                })
              }
            >
              Mark results ready
            </button>
          )}
          {!["submitted", "acknowledged", "resolved", "partly_resolved", "declined", "not_submitted"].includes(petition.status) && (
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--muted"
              disabled={busy}
              onClick={()=>setConfirmClose(true)}
            >
              Close as not submitted
            </button>
          )}
        </div>
      </section>

      </>}
      {tab==="signers"&&<>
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

      </>}
      {tab==="updates"&&<>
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
                  publicUrl: petition.environment==="practice"?"/clarion/update-streetlights.webp":null,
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
      </section></>}
      {tab==="comments"&&<div className="cp-pet-empty"><strong>Comment moderation is not enabled</strong><p>No user comments or signer names are exposed. A separate protected discussion service is needed.</p></div>}
      {confirmClose&&<PetitionSheet title="Close this petition?" close={()=>setConfirmClose(false)}><p>Signing stops for everyone. This records closure without submission.</p><div className="cp-pet-action-row"><button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={()=>setConfirmClose(false)}>Cancel</button><button type="button" className="cp-pet-btn cp-pet-danger" onClick={()=>{setConfirmClose(false);void run(async()=>{const res=await api.clarionPetitionSetStatus(petition.id,{status:"not_submitted",note:"Closed without submission."});onUpdated(res.petition);setNotice("Petition closed without submission.")})}}>Close</button></div></PetitionSheet>}
    </div>
  );
}
