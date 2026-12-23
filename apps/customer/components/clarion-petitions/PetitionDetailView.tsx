"use client";

/* eslint-disable @next/next/no-img-element */
import {
  friendlyErrorMessage,
  type PublicPetitionView,
  type SignerReceiptView,
} from "@peebee/shared";
import {
  AlertTriangle,
  Download,
  MapPin,
  Share2,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { PetitionResults } from "./PetitionResults";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { GoldBar } from "../clarion/ClarionCards";
import { PetitionOrganizerPanel } from "./PetitionOrganizerPanel";
import { PetitionReceiptPanel } from "./PetitionReceiptPanel";
import { PetitionSignSheet } from "./PetitionSignSheet";
import "./clarion-petitions.css";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

interface Props {
  slugOrId: string;
  onBack?: () => void;
  webShareBasePath?: string;
}

type DetailTab = "overview" | "receipt" | "organizer";

export function PetitionDetailView({ slugOrId, onBack, webShareBasePath = "/clarion-web/petitions" }: Props) {
  const { user } = useAuth();
  const [petition, setPetition] = useState<PublicPetitionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [justSignedReceipt, setJustSignedReceipt] = useState<SignerReceiptView | null>(null);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [draftSummary, setDraftSummary] = useState("");
  const [draftAction, setDraftAction] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.clarionPetitionGet(slugOrId);
      setPetition(res.petition);
      setDraftSummary(res.petition.summary);
      setDraftAction(res.petition.requestedAction);
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [slugOrId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function copyShareLink() {
    if (!petition) return;
    const path = `${webShareBasePath}/${encodeURIComponent(petition.slug)}${petition.environment === "practice" ? "?practice=server" : ""}`;
    try {
      const url = new URL(path, window.location.origin).href;
      await navigator.clipboard.writeText(url);
      setShareMsg("No-install WhatsApp/web share link copied.");
    } catch {
      setShareMsg(`Share path: ${path}`);
    }
  }

  async function downloadPublicPdf() {
    if (!petition) return;
    setPdfBusy(true);
    setError(null);
    try {
      const res = await api.clarionPetitionCreatePackage(petition.id, {
        packageKind: "public_summary",
        purpose: "Public petition summary download",
      });
      window.open(`${API_BASE}${res.downloadPath}`, "_blank", "noopener,noreferrer");
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setPdfBusy(false);
    }
  }

  if (loading) return <p role="status" className="text-sm text-ink-500">Loading petition…</p>;
  if (error && !petition) {
    return (
      <div className="cp-pet-alert cp-pet-alert--error">
        {error}
        {onBack && (
          <div className="mt-2">
            <button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={onBack}>
              Back to petitions
            </button>
          </div>
        )}
      </div>
    );
  }
  if (!petition) return null;
  if (petition.environment === "live" && petition.status === "draft") return (
    <section className="cp-pet-wrap" aria-label="Private petition draft">
      <div className="cp-pet-card">
        <strong>Private draft preparation only</strong>
        <p>Publication, signing and invitations are locked pending release review. Peebee does not submit petitions. Do not include signer personal information.</p>
        <h2 className="text-lg font-extrabold text-ink">{petition.title}</h2>
        {error && <p role="alert">{error}</p>}
        {petition.viewerCanManage && <>
          <PetitionResults key={petition.id} petition={petition} />
          <label className="cp-pet-label" htmlFor="private-petition-summary">Summary<textarea id="private-petition-summary" value={draftSummary} onChange={e=>setDraftSummary(e.target.value)} /></label>
          <label className="cp-pet-label" htmlFor="private-petition-action">Requested action<textarea id="private-petition-action" value={draftAction} onChange={e=>setDraftAction(e.target.value)} /></label>
          <button type="button" className="cp-pet-btn cp-pet-btn--gold" disabled={pdfBusy || draftSummary.trim().length<10 || draftAction.trim().length<10} onClick={async()=>{setPdfBusy(true);setError(null);try{const res=await api.clarionPetitionUpdateDraft(petition.id,{summary:draftSummary,requestedAction:draftAction});setPetition(res.petition);setShareMsg("Private draft saved.");}catch(e){setError(friendlyErrorMessage(e));}finally{setPdfBusy(false);}}}>Save draft</button>
          {shareMsg && <p role="status">{shareMsg}</p>}
        </>}
        {onBack && <button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={onBack}>Back to petitions</button>}
      </div>
    </section>
  );

  const pct =
    petition.targetSignatures && petition.targetSignatures > 0
      ? Math.min(100, Math.round((petition.counts.eligible / petition.targetSignatures) * 100))
      : 0;

  return (
    <article className="cp-pet-wrap" aria-label={petition.title}>
      {petition.viewerIsBackup&&petition.backupOrganizerStatus==="invited"&&<div className="cp-pet-card"><strong>Backup organizer invitation</strong><p>Accept responsibility for follow-through, not automatic access to private signer information.</p><div className="flex gap-2"><button type="button" className="cp-pet-btn cp-pet-btn--gold" onClick={async()=>{try{const res=await api.clarionPetitionBackupRespond(petition.id,true);setPetition(res.petition);}catch(e){setError(friendlyErrorMessage(e));}}}>Accept</button><button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={async()=>{try{const res=await api.clarionPetitionBackupRespond(petition.id,false);setPetition(res.petition);}catch(e){setError(friendlyErrorMessage(e));}}}>Decline</button></div></div>}
      {petition.environment === "practice" && (
        <div className="cp-pet-banner cp-pet-banner--warn">
          <span>
            <strong>Practice Pilot (Synthetic Data Only):</strong> Fictional Uganda petition for end-to-end testing. No
            real resident data, signatures, or government communications.
          </span>
          {onBack && (
            <button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={onBack}>
              All petitions
            </button>
          )}
        </div>
      )}

      {petition.missedHandover && (
        <div className="cp-pet-alert cp-pet-alert--error" role="status">
          <strong className="flex items-center gap-1.5">
            <AlertTriangle size={16} aria-hidden /> Target reached, not submitted
          </strong>
          The agreed handover date passed without a recorded submission. Private reminders have been sent to the
          organizer and backup organizer. No automatic submission or register transfer occurs.
        </div>
      )}

      <div className="filter-bar" role="tablist" aria-label="Petition views">
        <button type="button" role="tab" aria-selected={tab === "overview"} onClick={() => setTab("overview")}>
          Petition &amp; Sign
        </button>
        <button type="button" role="tab" aria-selected={tab === "receipt"} onClick={() => setTab("receipt")}>
          My Private Receipt
        </button>
        {petition.viewerCanManage && (
          <button type="button" role="tab" aria-selected={tab === "organizer"} onClick={() => setTab("organizer")}>
            Organizer Tools
          </button>
        )}
      </div>

      {tab === "receipt" && (
        <PetitionReceiptPanel
          initialReceipt={justSignedReceipt}
          onChanged={() => {
            void load();
          }}
        />
      )}

      {tab === "organizer" && petition.viewerCanManage && (
        <PetitionOrganizerPanel petition={petition} onUpdated={setPetition} />
      )}

      {tab === "overview" && (
        <div className="cp-pet-grid cp-pet-grid--detail">
          <div className="space-y-4">
            <section className="cp-pet-card">
              <img src={petition.coverUrl} alt="" className="cp-pet-evidence-img" />
              <div className="cp-pet-pills">
                <span className="cp-pet-pill cp-pet-pill--ink">{petition.statusLabel}</span>
                <span className="cp-pet-pill">{petition.category}</span>
                <span className="cp-pet-pill">v{petition.currentVersionNumber}</span>
                <span className="cp-pet-pill">
                  Authority: {petition.authorityStatus}
                </span>
              </div>

              <h2 className="text-2xl font-extrabold text-ink">{petition.title}</h2>
              <p className="flex items-center gap-1.5 text-xs text-ink-500">
                <MapPin size={14} aria-hidden />
                {petition.affectedAreaLabel} · Organized by {petition.organizerDisplayName}
                {petition.backupOrganizerName ? ` · Backup: ${petition.backupOrganizerName} (${petition.backupOrganizerStatus})` : ""}
              </p>

              <div className="cp-pet-banner">
                <div className="space-y-1 text-sm">
                  <p className="text-xs font-bold uppercase text-ink-500">Requested action / remedy</p>
                  <p className="font-semibold text-ink">{petition.requestedAction}</p>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-ink">{petition.summary}</p>

              <div className="grid grid-cols-1 gap-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-xs sm:grid-cols-2">
                <div>
                  <strong>Intended authority:</strong>{" "}
                  {petition.authorityName ?? "Unresolved — responsible office not yet confirmed"}
                  {petition.authorityOffice ? ` (${petition.authorityOffice})` : ""}
                </div>
                <div>
                  <strong>Eligibility:</strong> {petition.eligibilityDescription}
                </div>
                <div className="sm:col-span-2">
                  <strong>Legal format profile:</strong> {petition.legalFormatProfile.name} (
                  {petition.legalFormatProfile.confirmationStatus.toUpperCase()}) —{" "}
                  {petition.legalFormatProfile.disclaimer}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={() => void copyShareLink()}>
                  <Share2 size={15} aria-hidden /> Copy WhatsApp / web link
                </button>
                <button
                  type="button"
                  className="cp-pet-btn cp-pet-btn--muted"
                  disabled={pdfBusy}
                  onClick={() => void downloadPublicPdf()}
                >
                  <Download size={15} aria-hidden /> {pdfBusy ? "Building PDF…" : "Public Summary PDF"}
                </button>
              </div>
              {shareMsg && (
                <p role="status" className="text-xs font-semibold text-ink">
                  {shareMsg}
                </p>
              )}
            </section>

            {/* Aggregate Counts & Separate Verification Tiers (Zero PII) */}
            <section className="cp-pet-card" aria-label="Petition signature counts">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-base font-extrabold text-ink">
                  {petition.counts.eligible.toLocaleString("en-UG")} eligible signature
                  {petition.counts.eligible === 1 ? "" : "s"}
                  {petition.targetSignatures ? ` of ${petition.targetSignatures.toLocaleString("en-UG")} goal` : ""}
                </h3>
                <span className="text-xs text-ink-500">
                  Private addresses &amp; phones are never shown publicly
                </span>
              </div>
              {petition.targetSignatures && <GoldBar value={pct} label="Eligible signatures progress" />}

              <div className="cp-pet-stats">
                <div className="cp-pet-stat">
                  <strong>{petition.counts.eligible}</strong>
                  <span>Eligible</span>
                </div>
                <div className="cp-pet-stat">
                  <strong>{petition.counts.pendingReview}</strong>
                  <span>Pending review</span>
                </div>
                <div className="cp-pet-stat">
                  <strong>{petition.counts.withdrawn}</strong>
                  <span>Withdrawn</span>
                </div>
                <div className="cp-pet-stat">
                  <strong>{petition.counts.reconsentRequired}</strong>
                  <span>Awaiting re-consent</span>
                </div>
              </div>

              <p className="text-xs text-ink-500">
                <ShieldCheck size={13} className="inline mr-1" aria-hidden />
                Distinct verification tiers (eligible): Phone confirmed: {petition.counts.phoneConfirmed} · Assisted
                review: {petition.counts.assistedReview} · Residency self-declared:{" "}
                {petition.counts.residencySelfDeclared} · Residency independently verified:{" "}
                {petition.counts.residencyIndependentlyVerified}.
              </p>
            </section>

            {/* Approved Public Evidence (Separated from Signer Register) */}
            {petition.evidence.length > 0 && (
              <section className="cp-pet-card" aria-label="Supporting evidence">
                <h3 className="text-base font-extrabold text-ink">Supporting evidence (separate from signer register)</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {petition.evidence.map((ev) => (
                    <div key={ev.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs space-y-1.5">
                      {ev.publicUrl && <img src={ev.publicUrl} alt={ev.title} className="cp-pet-evidence-img" />}
                      <p className="font-bold text-ink">{ev.title}</p>
                      {ev.description && <p className="text-ink-500">{ev.description}</p>}
                      <span className="cp-pet-pill">{ev.moderationStatus}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Redacted Public Timeline & Outcome */}
            <section className="cp-pet-card" aria-label="Petition timeline and outcome">
              <h3 className="text-base font-extrabold text-ink">Submission &amp; follow-through timeline</h3>
              {petition.outcomeSummary && (
                <div className="cp-pet-alert cp-pet-alert--ok">
                  <strong>Recorded outcome ({petition.statusLabel}):</strong> {petition.outcomeSummary}
                </div>
              )}
              {petition.submissions.length > 0 && (
                <div className="space-y-2">
                  {petition.submissions.map((s) => (
                    <div key={s.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs space-y-1">
                      <p className="font-bold text-ink">
                        Submitted to {s.recipientAuthorityName} via {s.channel.replace(/_/g, " ")}
                      </p>
                      <p className="text-ink-500">
                        Submitted: {s.submittedAt} · Acknowledgment: <strong>{s.acknowledgmentStatus}</strong>
                        {s.acknowledgmentReference ? ` (${s.acknowledgmentProofType}: ${s.acknowledgmentReference})` : ""}
                      </p>
                      {s.redirectedToAuthority && (
                        <p className="text-ink">
                          Redirected to: <strong>{s.redirectedToAuthority}</strong> (renewed signer consent required
                          before transfer)
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="cp-pet-timeline">
                {petition.timeline.map((ev) => (
                  <div key={ev.id} className="cp-pet-timeline-item">
                    <strong>{ev.title}</strong>
                    <span className="text-ink-500">{ev.body}</span>
                    <time>{ev.createdAt}</time>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <div>
            {justSignedReceipt ? (
              <div className="space-y-3">
                <div className="cp-pet-alert cp-pet-alert--ok">
                  <strong>Signature recorded!</strong> Save your reference{" "}
                  <span className="cp-pet-code">{justSignedReceipt.signerRef}</span> and private code{" "}
                  <span className="cp-pet-code">{justSignedReceipt.receiptCode}</span> to reopen, correct, or withdraw
                  across devices.
                </div>
                <PetitionReceiptPanel
                  initialReceipt={justSignedReceipt}
                  onChanged={() => {
                    void load();
                  }}
                />
              </div>
            ) : (
              <PetitionSignSheet
                petition={petition}
                isSignedIn={Boolean(user)}
                onSigned={(receipt) => {
                  setJustSignedReceipt(receipt);
                  void load();
                }}
              />
            )}
          </div>
        </div>
      )}
    </article>
  );
}
